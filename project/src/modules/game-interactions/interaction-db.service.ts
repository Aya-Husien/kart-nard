import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';

type Bind = Record<string, string | number | boolean | null | number[]>;

@Injectable()
export class InteractionDb {
  constructor(@InjectConnection() private readonly db: Sequelize) {}

  select<T extends object>(sql: string, bind: Bind): Promise<T[]> {
    return this.db.query<T>(sql, { type: QueryTypes.SELECT, bind });
  }
}
