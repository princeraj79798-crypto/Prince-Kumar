import type {
  AgentStatus,
  BillingCycle,
  InsuranceCategory,
  KycStatus,
  PaymentMethod,
  PaymentStatus,
  PolicyStatus,
} from '../types/insurance';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'princeraj7979871606@gmail.com';

export const PRINCIPAL_ADVISOR = {
  fullName: 'Prince Kumar',
  advisorCode: 'PRI3658898',
  dpNumber: '3658898',
  partnerId: '674c737b385a3c0a88ab863c',
  profileUrl: 'https://advisor.turtlemintinsurance.com/profile/PRI3658898/prince_kumar',
  designation: 'General Insurance Advisor',
  email: 'princeraj7979871606@gmail.com',
  whatsappNumber: '917979871606',
  dateOfBirth: '2005-03-15',
  address:
    'S/O Dhiraj Kumar, Chailital, Nayagaon, Middle School, Post-Gulzarbagh, Thana-Alamganj, Gulzarbagh, Patna, Bihar 800007',
  city: 'Patna',
  state: 'Bihar',
  country: 'India',
  pincode: '800007',
  branch: 'Gulzarbagh, Patna, Bihar',
  experienceYears: 1,
  policiesSold: 6,
  coursesCompleted: 4,
  about:
    'Hi my name is Prince Kumar. I have been a General insurance advisor for the last 1 year. Let me help you pick the perfect plan based on your needs. I will only offer you policies from India’s most trusted insurance providers.',
  enabledProducts: [
    { name: 'Car Insurance', vertical: 'FW' },
    { name: 'Bike Insurance', vertical: 'TW' },
    { name: 'Commercial Vehicle', vertical: 'CV' },
    { name: 'Health Insurance', vertical: 'HEALTH' },
  ],
};

export const ICICI_ADVISOR = {
  fullName: 'Prince Kumar',
  companyName: 'ICICI Prudential Life Insurance Company Limited',
  shortCompany: 'ICICI Prudential Life Insurance',
  designation: 'Life Insurance Advisor',
  advisorCode: 'ICI01668614',
  partnerEmail: 'Prince1668614@iciciprupartner.com',
  personalEmail: 'princeraj7979871606@gmail.com',
  mobile: '+91 7979871606',
  whatsappNumber: '917979871606',
  website: 'https://www.iciciprulife.com',
  websiteDisplay: 'www.iciciprulife.com',
  branchAddress:
    '3rd Floor, Hari Ram Heritage, Plot No. 97/98, SP Verma Road, Patna District - Patna, Bihar - 800001',
  branchShort: 'SP Verma Road, Patna - 800001',
  personalAddress:
    'Chailital, Nayagaon, Middle School, Post-Gulzarbagh, Thana-Alamganj, Gulzarbagh, Patna, Bihar - 800007',
  cardImage: '/assets/aistudio/20261219_232537_9839cb91.jpg',
  focusProducts: [
    'Term Life Protection',
    'Whole Life & Savings Plans',
    'Health & Critical Illness Riders',
    'Child Education & Retirement',
  ],
};

export const BRAND_DEFAULTS = {
  companyName: 'PRINCE LIFE',
  tagline: 'Your Life, Your Future, Our Protection.',
  dashboardTitle: 'Prince Life Insurance Management System',
  supportEmail: 'princeraj7979871606@gmail.com',
  supportPhone: '+91 7979871606',
  branchAddress:
    'Chailital, Nayagaon, Post-Gulzarbagh, Thana-Alamganj, Patna, Bihar 800007, India',
  licenseNumber: 'PRI3658898',
  currency: 'INR' as const,
};

export const GENERATED_ASSETS = {
  loginHero: '/src/assets/images/login_architectural_hero_1797690552272.jpg',
  adminAvatar: '/src/assets/images/avatar_admin_director_1797690554662.jpg',
  agentOne: '/src/assets/images/avatar_agent_one_1797690553036.jpg',
  agentTwo: '/src/assets/images/avatar_agent_two_1797690554480.jpg',
  agentThree: '/src/assets/images/avatar_agent_three_1797690559320.jpg',
};

export const INSURANCE_CATEGORIES: InsuranceCategory[] = [
  'Life Insurance',
  'Health Insurance',
  'Motor Insurance',
  'Vehicle Insurance',
  'Term Insurance',
  'Personal Accident Insurance',
  'Travel Insurance',
  'Business Insurance',
];

export const CATEGORY_SHORT_LABELS: Record<InsuranceCategory, string> = {
  'Life Insurance': 'Life',
  'Health Insurance': 'Health',
  'Motor Insurance': 'Motor',
  'Vehicle Insurance': 'Vehicle',
  'Term Insurance': 'Term',
  'Personal Accident Insurance': 'Personal Accident',
  'Travel Insurance': 'Travel',
  'Business Insurance': 'Business',
};

export const CATEGORY_COLORS: Record<InsuranceCategory, string> = {
  'Life Insurance': '#0B1F3A',
  'Health Insurance': '#1E4E79',
  'Motor Insurance': '#B8860B',
  'Vehicle Insurance': '#3B6E8C',
  'Term Insurance': '#14365D',
  'Personal Accident Insurance': '#C89B2B',
  'Travel Insurance': '#4A7C9D',
  'Business Insurance': '#7A5C12',
};

export const BILLING_CYCLES: BillingCycle[] = [
  'Monthly',
  'Quarterly',
  'Half-Yearly',
  'Annual',
];

export const POLICY_STATUSES: PolicyStatus[] = [
  'Active',
  'Pending Renewal',
  'Expired',
  'Cancelled',
];

export const KYC_STATUSES: KycStatus[] = ['Verified', 'Pending', 'Incomplete'];

export const AGENT_STATUSES: AgentStatus[] = ['Active', 'On Leave', 'Inactive'];

export const PAYMENT_METHODS: PaymentMethod[] = [
  'UPI',
  'Bank Transfer',
  'Card',
  'Cheque',
  'Cash',
];

export const PAYMENT_STATUSES: PaymentStatus[] = ['Paid', 'Pending', 'Overdue'];

// Synced verbatim with firebase-blueprint.json bounds & patterns
export const VALIDATION_BOUNDS = {
  idPattern: /^[a-zA-Z0-9_\-]+$/,
  displayNameMax: 120,
  emailMax: 200,
  phoneMin: 5,
  phoneMax: 30,
  addressMax: 300,
  cityMax: 80,
  notesMax: 1000,
  paymentNotesMax: 500,
  codeMin: 2,
  codeMax: 40,
  policyNumMin: 3,
  policyNumMax: 40,
  receiptNumMin: 3,
  receiptNumMax: 40,
  commissionMin: 0,
  commissionMax: 50,
  premiumMax: 100000000,
  sumAssuredMax: 10000000000,
};

export function sanitizeString(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined && value !== '') {
      result[key] = value;
    }
  }
  return result;
}
