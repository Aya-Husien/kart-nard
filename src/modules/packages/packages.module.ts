import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { PackagesController } from './packages.controller.js';
import { PackagesService } from './packages.service.js';
import { Package } from './package.model.js';

@Module({
  imports: [SequelizeModule.forFeature([Package])],
  controllers: [PackagesController],
  providers: [PackagesService],
  exports: [PackagesService],
})
export class PackagesModule {}
