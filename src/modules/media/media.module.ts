import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { ServeStaticModule } from '@nestjs/serve-static';
import { resolve } from 'node:path';
import { Media } from './media.model.js';
import { MediaService } from './media.service.js';
import { MediaStorageService } from './media-storage.service.js';

@Module({
  imports: [
    SequelizeModule.forFeature([Media]),
    MediaStorageService,
    ServeStaticModule.forRoot({
      rootPath: resolve(process.env.UPLOADS_DIR ?? 'uploads'),
      serveRoot: '/uploads',
      serveStaticOptions: {
        index: false,
        dotfiles: 'deny',
        setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
      },
    }),
  ],
  providers: [MediaService, MediaStorageService],
  exports: [MediaService],
})
export class MediaModule {}