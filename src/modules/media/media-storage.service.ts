import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

@Injectable()
export class MediaStorageService {
  private readonly root = resolve(process.env.UPLOADS_DIR ?? 'uploads');

  /** يكتب الملف ويرجّع مساراً نسبياً (هو يلي بينخزن بالـ DB) */
  async save(folder: string, ext: string, data: Buffer): Promise<string> {
    const relative = `${folder}/${randomUUID()}.${ext}`;
    const absolute = this.toAbsolute(relative);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, data, { flag: 'wx' });
    return relative;
  }

  async delete(relative: string): Promise<void> {
    try {
      await unlink(this.toAbsolute(relative));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  }

  private toAbsolute(relative: string): string {
    const absolute = resolve(this.root, relative);
    if (!absolute.startsWith(this.root + sep)) throw new Error('Invalid media path');
    return absolute;
  }
}