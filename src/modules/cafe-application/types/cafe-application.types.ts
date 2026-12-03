import type { CafeApplicationStatus } from '../enums/cafe-application-status.enum.js';

/** What the applicant sees. opens_at / closes_at are 'HH:mm'. */
export interface CafeApplicationView {
  id: number;
  name: string;
  description: string | null;
  opens_at: string;
  closes_at: string;
  address: string;
  phone: string;
  status: CafeApplicationStatus;
  rejection_reason: string | null;
  cafe_id: number | null;
  reviewed_at: Date | null;
  created_at: Date;
}

/** What the admin sees: the view plus who applied and who reviewed. */
export interface AdminCafeApplicationView extends CafeApplicationView {
  user_id: number;
  reviewed_by: number | null;
  applicant_name: string;
  applicant_email: string;
  applicant_phone: string;
}

export interface LockedApplication {
  id: number;
  user_id: number;
  status: CafeApplicationStatus;
}

export interface PackageRef {
  id: number;
  kind: string;
  status: string;
}
