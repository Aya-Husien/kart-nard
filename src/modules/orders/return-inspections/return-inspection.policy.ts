import type { CreateReturnInspectionDto } from './return-inspection.dto.js';

export enum ReturnCondition {
  GOOD = 'GOOD',
  DAMAGED = 'DAMAGED',
  MISSING_PARTS = 'MISSING_PARTS',
  UNUSABLE = 'UNUSABLE',
}


// Validate the full physical return, not just individual DTO fields.
export function inspectionError(dto: CreateReturnInspectionDto, quantity: number): string | null {
  if (!Number.isSafeInteger(quantity) || quantity <= 0 ||
      !Number.isInteger(dto.good_quantity) || !Number.isInteger(dto.damaged_quantity) ||
      dto.good_quantity < 0 || dto.damaged_quantity < 0 ||
      dto.good_quantity + dto.damaged_quantity !== quantity) {
    return 'Good and damaged quantities must equal the rented quantity';
  }
  if (!Object.values(ReturnCondition).includes(dto.condition)) return 'Invalid return condition';
  if ((dto.condition === ReturnCondition.GOOD) !== (dto.damaged_quantity === 0)) {
    return 'Return condition must match the damaged quantity';
  }
  if (dto.notes != null && (typeof dto.notes !== 'string' || dto.notes.trim().length > 1000)) {
    return 'Inspection notes must be at most 1000 characters';
  }
  if (dto.condition !== ReturnCondition.GOOD && !dto.notes?.trim()) {
    return 'Notes are required for damaged, missing-parts or unusable games';
  }
  return null;
}
