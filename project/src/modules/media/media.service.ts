import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { UniqueConstraintError, type Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { detectFileType } from './file-type.detector.js';
import { MEDIA_OWNER_TYPES, type MediaOwnerType } from './media.constants.js';
import { MediaStorageService } from './media-storage.service.js';
import { Media } from './media.model.js';

export interface UploadedFileLike {
  originalname: string;
  buffer: Buffer;
}

export interface AttachInput {
  ownerType: MediaOwnerType;
  ownerId: number;
  file: UploadedFileLike;
  isPrimary?: boolean;
}

export interface AttachManyInput {
  ownerType: MediaOwnerType;
  ownerId: number;
  files: UploadedFileLike[];
  primaryIndex?: number;
}

export interface AttachManyResult {
  saved: Media[];
  failed: { filename: string; code: string; message: string }[];
}

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    @InjectModel(Media) private readonly mediaModel: typeof Media,
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly storage: MediaStorageService,
  ) {}

  assertPrimaryIndex(primaryIndex: number | undefined, fileCount: number): void {
    if (primaryIndex === undefined) return;
    if (!Number.isInteger(primaryIndex) || primaryIndex < 0 || primaryIndex >= fileCount) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Validation failed',
        details: [
          {
            field: 'primary_index',
            message: fileCount === 0 ? 'requires at least one file' : `must be an integer between 0 and ${fileCount - 1}`,
          },
        ],
      });
    }
  }

  
  private async attach({ ownerType, ownerId, file, isPrimary = false }: AttachInput): Promise<Media> {
    if (!MEDIA_OWNER_TYPES.includes(ownerType)) {
      throw new BadRequestException({ code: 'INVALID_OWNER_TYPE', message: `Unsupported owner type: ${ownerType}` });
    }
    const detected = detectFileType(file.buffer);
    if (!detected) {
      throw new BadRequestException({
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'File content is not a supported image, video or PDF',
      });
    }
    if (isPrimary && detected.mediaType !== 'IMAGE') {
      throw new BadRequestException({ code: 'PRIMARY_MUST_BE_IMAGE', message: 'Primary media must be an image' });
    }

   const path = await this.storage.save(`${ownerType.toLowerCase()}/${ownerId}`, detected.ext, file.buffer);
    try {
      return await this.sequelize.transaction(async (transaction) => {
        if (isPrimary) {
          await this.mediaModel.update(
            { is_primary: false },
            { where: { owner_type: ownerType, owner_id: ownerId, is_primary: true }, transaction },
          );
        }
        return this.mediaModel.create(
          {
            owner_type: ownerType,
            owner_id: ownerId,
            media_url: path,
            media_type: detected.mediaType,
            is_primary: isPrimary,
          },
          { transaction },
        );
      });
    } catch (err) {
      await this.deleteFileIfUnused(path);
      if (isPrimary && err instanceof UniqueConstraintError) {
        throw new ConflictException({
          code: 'PRIMARY_CONFLICT',
          message: 'The primary image was changed concurrently, please retry',
        });
      }
      throw err;
    }
  }

 async attachMany({
  ownerType,
  ownerId,
  files,
  primaryIndex,
}: AttachManyInput): Promise<AttachManyResult> {
  this.assertPrimaryIndex(primaryIndex, files.length);

  // The selected primary file must be a valid image.
  if (primaryIndex !== undefined) {
    const detected = detectFileType(files[primaryIndex].buffer);

    if (!detected || detected.mediaType !== 'IMAGE') {
      throw new BadRequestException({
        code: 'PRIMARY_MUST_BE_IMAGE',
        message: 'The selected primary media must be a valid image',
      });
    }
  }

  const result: AttachManyResult = {
    saved: [],
    failed: [],
  };

  for (const [i, file] of files.entries()) {
    try {
      result.saved.push(
        await this.attach({
          ownerType,
          ownerId,
          file,
          isPrimary: i === primaryIndex,
        }),
      );
    } catch (err) {
      if (err instanceof HttpException) {
        const body = err.getResponse() as { code?: string };

        result.failed.push({
          filename: file.originalname,
          code: body.code ?? 'MEDIA_REJECTED',
          message: err.message,
        });
      } else {
        this.logger.error(
          `Failed to save ${file.originalname}`,
          (err as Error)?.stack,
        );

        result.failed.push({
          filename: file.originalname,
          code: 'MEDIA_SAVE_FAILED',
          message: 'Could not save file',
        });
      }
    }
  }

  return result;
}

  /** Reassign polymorphic media records when an application becomes a cafe. */
  async moveOwner(
    fromType: MediaOwnerType,
    fromId: number,
    toType: MediaOwnerType,
    toId: number,
    transaction: Transaction,
  ): Promise<void> {
    await this.mediaModel.update(
      { owner_type: toType, owner_id: toId },
      { where: { owner_type: fromType, owner_id: fromId }, transaction },
    );
  }

  async remove(ownerType: MediaOwnerType, ownerId: number, mediaId: number): Promise<void> {
    const row = await this.mediaModel.findOne({ where: { id: mediaId, owner_type: ownerType, owner_id: ownerId } });
    if (!row) throw new NotFoundException({ code: 'MEDIA_NOT_FOUND', message: 'Media not found' });
    await row.destroy();
    await this.deleteFileIfUnused(row.media_url);
  }

  /** Delete the DB row atomically with owner changes; remove the physical file only after commit. */
  async removeInTransaction(ownerType: MediaOwnerType, ownerId: number, mediaId: number, transaction: Transaction): Promise<void> {
    const row = await this.mediaModel.findOne({
      where: { id: mediaId, owner_type: ownerType, owner_id: ownerId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!row) throw new NotFoundException({ code: 'MEDIA_NOT_FOUND', message: 'Media not found' });
    const path = row.media_url;
    await row.destroy({ transaction });
    transaction.afterCommit(async () => {
      await this.deleteFileIfUnused(path);
    });
  }

  /**
   * Several media rows may point at one stored file (a shared placeholder, or a picture reused
   * for another owner). Call this after the row is gone: the file is removed only when no other
   * media row still uses it. `media` is the only table that stores file paths. When the check
   * itself fails, the file is kept (an orphan file is safer than a broken picture).
   */
  private async deleteFileIfUnused(path: string): Promise<void> {
    try {
      const stillUsed = await this.mediaModel.count({ where: { media_url: path } });
      if (stillUsed > 0) return;
      await this.storage.delete(path);
    } catch (e) {
      this.logger.error(`Orphan file left: ${path}`, (e as Error)?.stack);
    }
  }
  
async findByOwners(
  ownerType: MediaOwnerType,
  ownerIds: number[],
  options: { primaryOnly?: boolean; transaction?: Transaction } = {},
): Promise<Map<number, Media[]>> {
  if (!MEDIA_OWNER_TYPES.includes(ownerType)) {
    throw new BadRequestException({ code: 'INVALID_OWNER_TYPE', message: `Unsupported owner type: ${ownerType}` });
  }
  const grouped = new Map<number, Media[]>();
  if (ownerIds.length === 0) return grouped;

  const rows = await this.mediaModel.findAll({
    where: {
      owner_type: ownerType,
      owner_id: ownerIds, 
      ...(options.primaryOnly ? { is_primary: true } : {}),
    },
    order: [['is_primary', 'DESC'], ['id', 'ASC']],
    transaction: options.transaction,
  });

  for (const row of rows) {
    const list = grouped.get(row.owner_id);
    if (list) list.push(row);
    else grouped.set(row.owner_id, [row]);
  }
  return grouped;
}
}