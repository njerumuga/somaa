import { z } from 'zod';

export type SubscriptionTier = 'starter' | 'growth' | 'enterprise';
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'suspended';
export type SubscriptionFeature =
  | 'website_builder'
  | 'students_streams'
  | 'attendance'
  | 'exams_report_cards'
  | 'manual_fee_ledger'
  | 'mpesa_reconciliation'
  | 'whatsapp_parent_bot'
  | 'online_admissions'
  | 'bulk_sms'
  | 'sickbay_library'
  | 'payroll'
  | 'custom_domain'
  | 'live_bus_gps'
  | 'gate_pickup'
  | 'campus_analytics';

export const TIER_PRICING_KES = {
  starter: 50,
  growth: 100,
  enterprise: 150,
} as const satisfies Record<SubscriptionTier, number>;

const TIER_RANK: Record<SubscriptionTier, number> = {
  starter: 0,
  growth: 1,
  enterprise: 2,
};

const FEATURE_MINIMUM_TIER: Record<SubscriptionFeature, SubscriptionTier> = {
  website_builder: 'starter',
  students_streams: 'starter',
  attendance: 'starter',
  exams_report_cards: 'starter',
  manual_fee_ledger: 'starter',
  mpesa_reconciliation: 'growth',
  whatsapp_parent_bot: 'growth',
  online_admissions: 'growth',
  bulk_sms: 'growth',
  sickbay_library: 'growth',
  payroll: 'growth',
  custom_domain: 'enterprise',
  live_bus_gps: 'enterprise',
  gate_pickup: 'enterprise',
  campus_analytics: 'enterprise',
};

export function requiredTierForFeature(feature: SubscriptionFeature): SubscriptionTier {
  return FEATURE_MINIMUM_TIER[feature];
}

export function getEffectiveSubscriptionStatus(
  status: SubscriptionStatus,
  trialEndsAt: string | null,
  now: number = Date.now(),
): SubscriptionStatus {
  if (status !== 'trialing') return status;
  const trialEnd = trialEndsAt ? Date.parse(trialEndsAt) : Number.NaN;
  return Number.isFinite(trialEnd) && trialEnd > now ? 'trialing' : 'past_due';
}

export function canAccessFeature(
  tier: SubscriptionTier,
  status: SubscriptionStatus,
  feature: SubscriptionFeature,
): boolean {
  return (
    (status === 'trialing' || status === 'active') &&
    TIER_RANK[tier] >= TIER_RANK[requiredTierForFeature(feature)]
  );
}

export type StaffRole =
  | 'admin'
  | 'principal'
  | 'bursar'
  | 'teacher'
  | 'staff'
  | 'nurse'
  | 'librarian'
  | 'gate'
  | 'driver';

export type CBCLevel = 'EE' | 'ME' | 'AE' | 'BE';

export interface SchoolThemeColors {
  primary: string;
  secondary: string;
  accent: string;
}

export interface WebsiteSectionsConfig {
  hero: boolean;
  principal_welcome: boolean;
  term_dates: boolean;
  gallery: boolean;
  fee_downloads: boolean;
  admissions: boolean;
}

export interface SchoolTenant {
  id: string;
  name: string;
  slug: string;
  custom_domain?: string | null;
  motto?: string | null;
  principal_welcome?: string | null;
  term_dates?: string | null;
  logo_url?: string | null;
  phone?: string | null;
  email?: string | null;
  county?: string | null;
  theme_colors: SchoolThemeColors;
  website_sections: WebsiteSectionsConfig;
  subscription_tier: SubscriptionTier;
  subscription_status?: SubscriptionStatus;
  trial_ends_at?: string;
}

export interface SchoolOnboardingInput {
  name: string;
  slug: string;
  county: string;
  principalName: string;
  email: string;
  phone: string;
  password: string;
}

export type LearnerGender = 'M' | 'F';
export type BoardingStatus = 'day' | 'boarding';

export function normalizeKenyanPhone(phone: string): string | null {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);

  if (digits.startsWith('254')) {
    digits = digits.slice(3);
  } else if (digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  const normalized = `+254${digits}`;
  return /^(?:\+254|254|0)[17]\d{8}$/.test(normalized) ? normalized : null;
}

export function subjectCodeFromName(subjectName: string): string {
  return subjectName
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
}

export const learnerImportRowSchema = z
  .object({
    admission_number: z.string().trim().min(1).max(64),
    first_name: z.string().trim().min(1).max(120),
    last_name: z.string().trim().min(1).max(120),
    gender: z.enum(['M', 'F']),
    grade_level: z.string().trim().min(1).max(80),
    stream_name: z.string().trim().min(1).max(80),
    boarding_status: z.enum(['day', 'boarding']),
    guardian_name: z.string().trim().max(120).optional().default(''),
    guardian_phone: z
      .string()
      .trim()
      .optional()
      .default('')
      .refine((phone) => phone === '' || /^(?:\+254|254|0)[17]\d{8}$/.test(phone), {
        message: 'Enter a Kenyan phone number in +254 format.',
      }),
  })
  .superRefine((learner, context) => {
    if (Boolean(learner.guardian_name) !== Boolean(learner.guardian_phone)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Guardian name and phone must both be provided.',
      });
    }
  });

export type LearnerImportRow = z.infer<typeof learnerImportRowSchema>;

export interface SchoolStream {
  id: string;
  school_id: string;
  grade_level: string;
  stream_name: string;
}

export interface LearnerRecord {
  id: string;
  school_id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
  gender: LearnerGender | null;
  stream_id: string | null;
  guardian_id: string | null;
  boarding_status: BoardingStatus;
  status: 'active' | 'alumni' | 'transferred' | 'suspended';
}

export interface FeeStructure {
  id: string;
  school_id: string;
  term_id: string;
  grade_level: string;
  boarding_status: BoardingStatus;
  amount: number;
}

export interface KenyanPayrollContract {
  basicSalary: number;
  houseAllowance: number;
  transportAllowance: number;
}

export interface KenyanPayrollCalculation {
  grossPay: number;
  pensionablePay: number;
  nssf: number;
  employerNssf: number;
  shif: number;
  housingLevy: number;
  employerHousingLevy: number;
  taxablePay: number;
  paye: number;
  totalDeductions: number;
  netPay: number;
}

const roundKes = (amount: number): number => Math.round((amount + Number.EPSILON) * 100) / 100;

export function calculateKenyanPayroll(
  contract: KenyanPayrollContract,
): KenyanPayrollCalculation {
  const salaryParts = [
    contract.basicSalary,
    contract.houseAllowance,
    contract.transportAllowance,
  ];
  if (salaryParts.some((amount) => !Number.isFinite(amount) || amount < 0)) {
    throw new RangeError('Salary and allowance amounts must be finite non-negative KES values.');
  }

  const grossPay = roundKes(salaryParts.reduce((total, amount) => total + amount, 0));
  const pensionablePay = grossPay;
  const tierOnePay = Math.min(pensionablePay, 9_000);
  const tierTwoPay = Math.min(Math.max(pensionablePay - 9_000, 0), 99_000);
  const nssf = roundKes(Math.min((tierOnePay + tierTwoPay) * 0.06, 6_480));
  const employerNssf = nssf;
  const shif = roundKes(Math.max(300, grossPay * 0.0275));
  const housingLevy = roundKes(grossPay * 0.015);
  const employerHousingLevy = housingLevy;
  const taxablePay = roundKes(Math.max(0, grossPay - nssf - shif - housingLevy));

  let remainingTaxable = taxablePay;
  let grossPaye = 0;
  for (const [bandSize, rate] of [
    [24_000, 0.1],
    [8_333, 0.25],
    [467_667, 0.3],
    [300_000, 0.325],
  ] as const) {
    const taxableInBand = Math.min(remainingTaxable, bandSize);
    grossPaye += taxableInBand * rate;
    remainingTaxable -= taxableInBand;
    if (remainingTaxable <= 0) break;
  }
  if (remainingTaxable > 0) grossPaye += remainingTaxable * 0.35;

  const paye = roundKes(Math.max(0, grossPaye - 2_400));
  const totalDeductions = roundKes(nssf + shif + housingLevy + paye);
  const netPay = roundKes(grossPay - totalDeductions);

  return {
    grossPay,
    pensionablePay,
    nssf,
    employerNssf,
    shif,
    housingLevy,
    employerHousingLevy,
    taxablePay,
    paye,
    totalDeductions,
    netPay,
  };
}

export const admissionApplicationSchema = z.object({
  applicant_first_name: z.string().trim().min(1).max(120),
  applicant_last_name: z.string().trim().min(1).max(120),
  dob: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((value) => {
      const date = new Date(`${value}T00:00:00.000Z`);
      return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
    }, 'Enter a valid date of birth.')
    .refine((value) => value <= new Date().toISOString().slice(0, 10), 'Date of birth cannot be in the future.'),
  gender: z.enum(['M', 'F']),
  target_grade: z.string().trim().min(1).max(80),
  guardian_name: z.string().trim().min(1).max(120),
  guardian_phone: z.string().trim().min(8).max(24),
  previous_school: z.string().trim().max(160).optional().default(''),
  consent_given: z.literal(true),
});

export type AdmissionApplicationInput = z.infer<typeof admissionApplicationSchema>;

const RESERVED_SCHOOL_SLUGS = new Set([
  'admin',
  'api',
  'app',
  'dashboard',
  'login',
  'onboarding',
  'www',
]);

export function isValidSchoolSlug(slug: string): boolean {
  return (
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) &&
    !RESERVED_SCHOOL_SLUGS.has(slug)
  );
}

/**
 * Converts a numerical score (0-100) into Kenyan CBC Rubric Level
 */
export function scoreToCBCLevel(score: number): CBCLevel {
  if (score >= 80) return 'EE'; // Exceeding Expectations
  if (score >= 60) return 'ME'; // Meeting Expectations
  if (score >= 40) return 'AE'; // Approaching Expectations
  return 'BE'; // Below Expectations
}
