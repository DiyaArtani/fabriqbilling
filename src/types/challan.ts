export type MasterType = 'customers' | 'makers' | 'packaging' | 'items';

export interface CustomerMaster {
  id: string;
  name: string;
  address: string;
  contactNumber: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MakerMaster {
  id: string;
  name: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PackagingMaster {
  id: string;
  name: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ItemMaster {
  id: string;
  name: string;
  jcNo: string;
  mkNo: string;
  partyName: string;
  makerName: string;
  fabric: string;
  quantity: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MastersCollection {
  customers: CustomerMaster[];
  makers: MakerMaster[];
  packaging: PackagingMaster[];
  items: ItemMaster[];
}

export interface ChallanLineItem {
  srNo: number;
  jcNoId?: string;
  jcNo: string;
  mkNoId?: string;
  mkNo: string;
  itemId: string;
  itemName: string;
  qty: number | '';
  rate: number | '';
  amount: number;
}

export interface BusinessSettings {
  businessName: string;
  tagline: string;
  address: string;
  proprietorName: string;
  signatoryTitle: string;
  logoDataUrl: string | null;
  defaultPaperSize: 'A4';
  orientation: 'portrait';
  dateFormat: 'DD/MM/YYYY';
  currency: 'INR';
  defaultItemRows: number;
}

export interface SequenceState {
  startingNumber: number;
  nextAvailableNumber: number;
  lastAllocatedNumber: number | null;
}

export interface Challan {
  id: string;
  challanNumber: number;
  date: string; // DD/MM/YYYY
  customerId: string;
  customerSnapshot: {
    id: string;
    name: string;
    address: string;
    contactNumber: string;
  };
  makerId: string;
  makerSnapshot: {
    id: string;
    name: string;
  };
  packingId: string;
  packingSnapshot: {
    id: string;
    name: string;
  };
  bagsId: string;
  bagsSnapshot: {
    id: string;
    name: string;
  };
  items: ChallanLineItem[];
  totalQty: number;
  totalAmount: number;
  status: 'Issued' | 'Updated';
  businessSnapshot: BusinessSettings;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface ChallanDraftPayload {
  date: string;
  customerId: string;
  makerId: string;
  packingId: string;
  bagsText: string;
  items: ChallanLineItem[];
}

export interface DashboardStats {
  totalChallans: number;
  challansToday: number;
  totalQuantity: number;
  totalAmount: number;
  totalCustomers: number;
  totalItems: number;
}

export interface UserSession {
  uid?: string;
  email: string;
  displayName: string;
  role: 'admin' | 'operator';
}

export interface RegisteredBusiness {
  id: string;
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
  businessName: string;
  tagline: string;
  address: string;
  proprietorName: string;
  signatoryTitle: string;
  contactNumber: string;
  logoDataUrl: string | null;
  status: 'Active' | 'Inactive';
  challansCount?: number;
  totalBilledAmount?: number;
  totalQuantity?: number;
  customersCount?: number;
  itemsCount?: number;
  lastLoginAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface BootstrapResponse {
  settings: BusinessSettings;
  sequence: SequenceState;
  masters: MastersCollection;
  challans: Challan[];
  stats: DashboardStats;
}
