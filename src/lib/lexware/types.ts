// Shapes of the Lexware Office public API as used by the sync engine.
// NOTE: the generic single-voucher GET/PATCH path is unconfirmed in our docs pass (see VOUCHER_PATH in http.ts).
export type VoucherType = "salesinvoice" | "salescreditnote" | "purchaseinvoice" | "purchasecreditnote";
export type VoucherStatus = "blank" | "unchecked" | "open" | "paid" | "paidoff" | "voided" | "transferred" | "sepadebit";

export interface Profile { organizationId: string; companyName: string; taxType: string; smallBusiness: boolean; businessFeatures: string[] }
export interface Page<T> { content: T[]; totalPages: number; totalElements: number; number: number; last: boolean }
export interface VoucherRow {
  id: string; voucherType: VoucherType; voucherStatus: VoucherStatus; voucherNumber: string | null; voucherDate: string; updatedDate: string;
  dueDate: string | null; contactName: string | null; totalAmount: number; openAmount: number; currency: "EUR"; archived: boolean;
}
export interface VoucherDetail extends VoucherRow { contactId: string | null; categoryId: string; remark: string | null; version: number }
export interface PaymentDetail { openAmount: number; paymentStatus: "balanced" | "openRevenue" | "openExpense"; paidDate: string | null; paymentItems: { type: string; postingDate: string; amount: number }[] }
export interface ContactRow { id: string; displayName: string; roles: ("customer" | "vendor")[]; email: string | null; phone: string | null; vatId?: string | null; taxNumber?: string | null; iban?: string | null; street?: string | null; zip?: string | null; city?: string | null; countryCode?: string | null }
/** Fields a vendor contact can carry in Lexware (IBAN is kept locally only – Lexware's contact schema has no IBAN field). */
export interface VendorProfile { name: string; vatId?: string | null; taxNumber?: string | null; iban?: string | null; street?: string | null; zip?: string | null; city?: string | null; countryCode?: string | null; email?: string | null; phone?: string | null }
export interface PostingCategoryRow { id: string; name: string; type: "income" | "outgo"; groupName: string | null; splitAllowed: boolean; contactRequired: boolean }
export interface CreateVoucherInput { voucherType: VoucherType; voucherDate: string; totalAmount: number; categoryId: string; contactName: string | null; remark: string; voucherNumber?: string }
export interface PatchVoucherInput { categoryId?: string; totalAmount?: number; voucherDate?: string; contactName?: string | null; voucherStatus?: "open" }

export interface LexwareApi {
  profile(): Promise<Profile>;
  voucherlist(q: { page: number; size: number; updatedDateFrom?: string }): Promise<Page<VoucherRow>>;
  voucher(id: string): Promise<VoucherDetail>;
  payments(id: string): Promise<PaymentDetail>;
  contacts(page: number, size: number): Promise<Page<ContactRow>>;
  createContact(p: VendorProfile): Promise<{ id: string }>;
  updateContact(id: string, patch: Partial<VendorProfile>): Promise<void>;
  postingCategories(): Promise<PostingCategoryRow[]>;
  createVoucher(input: CreateVoucherInput): Promise<{ id: string }>;
  patchVoucher(id: string, patch: PatchVoucherInput): Promise<void>;
  /** Files endpoint (type=voucher): triggers Lexware OCR and immediately creates a voucher in blank -> unchecked status. */
  uploadFile(file: Buffer, fileName: string, mime: string): Promise<{ voucherId: string }>;
  createSubscription(eventType: string, callbackUrl: string): Promise<{ subscriptionId: string }>;
  deleteSubscription(id: string): Promise<void>;
}

export class RateLimitError extends Error { constructor() { super("Lexware rate limit (429) – retries exhausted"); } }
export class AuthError extends Error { constructor(m = "Lexware 401 Unauthorized") { super(m); } }
export class LexwareError extends Error { constructor(public status: number, m: string) { super(m); } }
