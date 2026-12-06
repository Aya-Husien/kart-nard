import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { RETRY_LATER_MESSAGE } from './assistant.constants.js';

/** Same rate limiting as ThrottlerGuard, but the customer gets a friendly message instead of "ThrottlerException: Too Many Requests". */
@Injectable()
export class AssistantThrottlerGuard extends ThrottlerGuard {
  protected override throwThrottlingException(): Promise<void> {
    throw new HttpException(RETRY_LATER_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
  }
}
