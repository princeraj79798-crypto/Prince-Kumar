import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'admin' | 'agent';

export type InsuranceCategory =
  | 'Life Insurance'
  | 'Health Insurance'
  | 'Motor Insurance'
  | 'Vehicle Insurance'
  | 'Term Insurance'
  | 'Personal Accident Insurance'
  | 'Travel Insurance'
  | 'Business Insurance';

export type BillingCycle = 'Monthly' | 'Quarterly' | 'Half-Yearly' | 'Annual';

export type PolicyStatus = 'Active' | 'Pending Renewal' | 'Expired' | 'Cancelled';

export type KycStatus = 'Verified' | 'Pending' | 'Incomplete';

export type AgentStatus = 'Active' | 'On Leave' | 'Inactive';

export type PaymentMethod = 'UPI' | 'Bank Transfer' | 'Card' | 'Cheque' | 'Cash';

export type PaymentStatus = 'Paid' | 'Pending' | 'Overdue';

export type NotificationType = 'expiry' | 'premium' | 'customer' | 'payment';

export type NotificationPriority = 'high' | 'medium' | 'low';

export type NavSection =
  | 'overview'
  | 'advisor'
  | 'quotes'
  | 'policies'
  | 'customers'
  | 'agents'
  | 'payments'
  | 'reports'
  | 'notifications'
  | 'settings';

export interface UserProfile {
  id: string;
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  photoURL?: string;
  role: UserRole;
  designation?: string;
  branch?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Customer {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  address?: string;
  city?: string;
  dateOfBirth?: string;
  nomineeName?: string;
  occupation?: string;
  kycStatus: KycStatus;
  notes?: string;
  joinedDate: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Agent {
  id: string;
  agentCode: string;
  fullName: string;
  email: string;
  phone: string;
  photoURL?: string;
  specialization?: string;
  commissionRate: number;
  targetAmount: number;
  status: AgentStatus;
  joinedDate: string;
  branch?: string;
  linkedUid?: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Policy {
  id: string;
  policyNumber: string;
  category: InsuranceCategory;
  planName: string;
  customerId: string;
  customerName: string;
  agentId?: string;
  agentName?: string;
  sumAssured: number;
  premiumAmount: number;
  billingCycle: BillingCycle;
  startDate: string;
  expiryDate: string;
  status: PolicyStatus;
  notes?: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Payment {
  id: string;
  receiptNumber: string;
  policyId: string;
  policyNumber: string;
  category?: string;
  customerId: string;
  customerName: string;
  agentId?: string;
  agentName?: string;
  amount: number;
  dueDate: string;
  paidDate?: string;
  paymentMethod: PaymentMethod;
  status: PaymentStatus;
  notes?: string;
  reminderSentAt?: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: NotificationType;
  priority: NotificationPriority;
  relatedEntityId?: string;
  relatedEntityType?: 'policy' | 'customer' | 'payment' | 'agent';
  isRead: boolean;
  createdBy: string;
  createdAt?: Timestamp | null;
}

export interface BusinessSettings {
  companyName: string;
  tagline: string;
  dashboardTitle: string;
  supportEmail?: string;
  supportPhone?: string;
  branchAddress?: string;
  licenseNumber?: string;
  currency: 'INR' | 'USD';
  sampleSeeded?: boolean;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}
