import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';

export const RESETTABLE_ROLES = ['customer', 'seller', 'staff'] as const;
export type ResettableRole = typeof RESETTABLE_ROLES[number];

export class AdminPasswordResetDto {
  @IsOptional()
  @IsIn([...RESETTABLE_ROLES, 'admin'])
  role?: ResettableRole | 'admin';
}

export class AdminUsersQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsIn([...RESETTABLE_ROLES, 'all'])
  role?: ResettableRole | 'all';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
