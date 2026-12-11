import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  setDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import type {
  BootstrapResponse,
  BusinessSettings,
  Challan,
  ChallanDraftPayload,
  ChallanLineItem,
  CustomerMaster,
  DashboardStats,
  ItemMaster,
  MakerMaster,
  MastersCollection,
  MasterType,
  PackagingMaster,
  RegisteredBusiness,
  SequenceState,
} from '../types/challan';
import { requireDb } from './firebase';

const APP_STATE_COLLECTION = 'app_state';
const SETTINGS_DOC_ID = 'settings';
const SEQUENCE_DOC_ID = 'sequence';
const BUSINESSES_COLLECTION = 'businesses';
const CHALLANS_COLLECTION = 'challans';
const ISSUED_NUMBERS_COLLECTION = 'issuedChallanNumbers';
const IDEMPOTENCY_COLLECTION = 'idempotencyLedger';

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
  businessName: '',
  tagline: '',
  address: '',
  proprietorName: '',
  signatoryTitle: '',
  logoDataUrl: null,
  defaultPaperSize: 'A4',
  orientation: 'portrait',
  dateFormat: 'DD/MM/YYYY',
  currency: 'INR',
  defaultItemRows: 15,
};

export const DEFAULT_SEQUENCE_STATE: SequenceState = {
  startingNumber: 1001,
  nextAvailableNumber: 1001,
  lastAllocatedNumber: null,
};

function requireBusinessId(businessId: string): string {
  const id = normalizeStr(businessId);
  if (!id) {
    throw new Error('Active business ID is missing. Please sign in again.');
  }
  return id;
}

function bizDoc(db: Firestore, businessId: string) {
  return doc(db, BUSINESSES_COLLECTION, businessId);
}

function bizCollection(db: Firestore, businessId: string, name: string) {
  return collection(db, BUSINESSES_COLLECTION, businessId, name);
}

function bizSubDoc(db: Firestore, businessId: string, colName: string, docId: string) {
  return doc(db, BUSINESSES_COLLECTION, businessId, colName, docId);
}

function normalizeStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function normalizeKey(val: string): string {
  return val.trim().toLowerCase().replace(/\s+/g, ' ');
}

function roundQty(val: number): number {
  return Math.round(val * 1000) / 1000;
}

function itemIdentityKey(fields: {
  name: string;
  jcNo: string;
  mkNo: string;
  partyName: string;
  makerName: string;
  fabric: string;
}): string {
  return [
    normalizeKey(fields.name),
    normalizeKey(fields.jcNo),
    normalizeKey(fields.mkNo),
    normalizeKey(fields.partyName),
    normalizeKey(fields.makerName),
    normalizeKey(fields.fabric),
  ].join('|');
}

function formatTodayDDMMYYYY(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function normalizeItemRecord(raw: Partial<ItemMaster> & { id: string }): ItemMaster {
  return {
    id: raw.id,
    name: raw.name || '',
    jcNo: raw.jcNo || '',
    mkNo: raw.mkNo || '',
    partyName: raw.partyName || '',
    makerName: raw.makerName || '',
    fabric: raw.fabric || '',
    quantity:
      typeof raw.quantity === 'number' && !Number.isNaN(raw.quantity)
        ? Math.max(0, roundQty(raw.quantity))
        : 0,
    active: raw.active !== false,
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function aggregateItemQuantities(items: ChallanLineItem[]): Map<string, number> {
  const usage = new Map<string, number>();
  for (const row of items) {
    if (!row.itemId) continue;
    const qty = row.qty === '' || row.qty === null || row.qty === undefined ? 0 : Number(row.qty);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    usage.set(row.itemId, roundQty((usage.get(row.itemId) || 0) + qty));
  }
  return usage;
}

function sanitizeLineItems(items: ChallanLineItem[]): {
  sanitized: ChallanLineItem[];
  totalQty: number;
  totalAmount: number;
} {
  let totalQty = 0;
  let totalAmount = 0;

  const sanitized: ChallanLineItem[] = items.map((row, idx) => {
    const qtyNum =
      row.qty === '' || row.qty === null || row.qty === undefined
        ? 0
        : Math.max(0, Number(row.qty) || 0);
    const rateNum =
      row.rate === '' || row.rate === null || row.rate === undefined
        ? 0
        : Math.max(0, Number(row.rate) || 0);
    const hasQty =
      row.qty !== '' && row.qty !== null && row.qty !== undefined && !Number.isNaN(Number(row.qty));
    const hasRate =
      row.rate !== '' &&
      row.rate !== null &&
      row.rate !== undefined &&
      !Number.isNaN(Number(row.rate));
    const amount = hasQty && hasRate ? Math.round(qtyNum * rateNum * 100) / 100 : 0;

    if (hasQty) totalQty += qtyNum;
    totalAmount += amount;

    return {
      srNo: idx + 1,
      jcNo: normalizeStr(row.jcNo),
      mkNo: normalizeStr(row.mkNo),
      itemId: normalizeStr(row.itemId),
      itemName: normalizeStr(row.itemName),
      qty: hasQty ? qtyNum : ('' as const),
      rate: hasRate ? rateNum : ('' as const),
      amount,
    };
  });

  return {
    sanitized,
    totalQty: roundQty(totalQty),
    totalAmount: Math.round(totalAmount * 100) / 100,
  };
}

function computeDashboardStats(challans: Challan[], masters: MastersCollection): DashboardStats {
  const today = formatTodayDDMMYYYY();
  let challansToday = 0;
  let totalQuantity = 0;
  let totalAmount = 0;

  for (const ch of challans) {
    if (ch.date === today) {
      challansToday += 1;
    }
    totalQuantity += Number(ch.totalQty) || 0;
    totalAmount += Number(ch.totalAmount) || 0;
  }

  return {
    totalChallans: challans.length,
    challansToday,
    totalQuantity: roundQty(totalQuantity),
    totalAmount: Math.round(totalAmount * 100) / 100,
    totalCustomers: masters.customers.filter((c) => c.active !== false).length,
    totalItems: masters.items.filter((i) => i.active !== false).length,
  };
}

function sortByCreatedAsc<T extends { createdAt?: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
}

function sortChallansNewestFirst(list: Challan[]): Challan[] {
  return [...list].sort((a, b) => {
    const timeCmp = (b.createdAt || '').localeCompare(a.createdAt || '');
    if (timeCmp !== 0) return timeCmp;
    return (b.challanNumber || 0) - (a.challanNumber || 0);
  });
}

async function fetchAllMasters(db: Firestore, businessId: string): Promise<MastersCollection> {
  const [customersSnap, makersSnap, packagingSnap, itemsSnap] = await Promise.all([
    getDocs(bizCollection(db, businessId, 'customers')),
    getDocs(bizCollection(db, businessId, 'makers')),
    getDocs(bizCollection(db, businessId, 'packaging')),
    getDocs(bizCollection(db, businessId, 'items')),
  ]);

  const customers = sortByCreatedAsc(
    customersSnap.docs.map((d) => ({ ...(d.data() as CustomerMaster), id: d.id }))
  );
  const makers = sortByCreatedAsc(
    makersSnap.docs.map((d) => ({ ...(d.data() as MakerMaster), id: d.id }))
  );
  const packaging = sortByCreatedAsc(
    packagingSnap.docs.map((d) => ({ ...(d.data() as PackagingMaster), id: d.id }))
  );
  const items = sortByCreatedAsc(
    itemsSnap.docs.map((d) => normalizeItemRecord({ ...(d.data() as ItemMaster), id: d.id }))
  );

  return { customers, makers, packaging, items };
}

async function fetchAllChallans(db: Firestore, businessId: string): Promise<Challan[]> {
  const challansSnap = await getDocs(bizCollection(db, businessId, CHALLANS_COLLECTION));
  const list = challansSnap.docs.map((d) => ({ ...(d.data() as Challan), id: d.id }));
  return sortChallansNewestFirst(list);
}

async function fetchStatsSnapshot(db: Firestore, businessId: string): Promise<DashboardStats> {
  const [challans, masters] = await Promise.all([
    fetchAllChallans(db, businessId),
    fetchAllMasters(db, businessId),
  ]);
  return computeDashboardStats(challans, masters);
}

export const api = {
  async bootstrap(businessId: string): Promise<BootstrapResponse> {
    const db = requireDb();
    const bid = requireBusinessId(businessId);
    const settingsRef = bizSubDoc(db, bid, APP_STATE_COLLECTION, SETTINGS_DOC_ID);
    const sequenceRef = bizSubDoc(db, bid, APP_STATE_COLLECTION, SEQUENCE_DOC_ID);

    const [settingsSnap, sequenceSnap, masters, challans] = await Promise.all([
      getDoc(settingsRef),
      getDoc(sequenceRef),
      fetchAllMasters(db, bid),
      fetchAllChallans(db, bid),
    ]);

    let settings: BusinessSettings;
    if (settingsSnap.exists()) {
      settings = { ...DEFAULT_BUSINESS_SETTINGS, ...(settingsSnap.data() as Partial<BusinessSettings>) };
    } else {
      const bizSnap = await getDoc(bizDoc(db, bid));
      const bizData = bizSnap.exists() ? (bizSnap.data() as Partial<RegisteredBusiness>) : null;
      settings = {
        ...DEFAULT_BUSINESS_SETTINGS,
        businessName: normalizeStr(bizData?.businessName) || DEFAULT_BUSINESS_SETTINGS.businessName,
        address: normalizeStr(bizData?.address) || DEFAULT_BUSINESS_SETTINGS.address,
        proprietorName:
          normalizeStr(bizData?.proprietorName) ||
          normalizeStr(bizData?.businessName) ||
          DEFAULT_BUSINESS_SETTINGS.proprietorName,
        tagline: normalizeStr(bizData?.tagline) || DEFAULT_BUSINESS_SETTINGS.tagline,
        signatoryTitle:
          normalizeStr(bizData?.signatoryTitle) || DEFAULT_BUSINESS_SETTINGS.signatoryTitle,
      };
      await setDoc(settingsRef, settings);
    }

    let sequence: SequenceState;
    if (sequenceSnap.exists()) {
      sequence = { ...DEFAULT_SEQUENCE_STATE, ...(sequenceSnap.data() as Partial<SequenceState>) };
    } else {
      sequence = { ...DEFAULT_SEQUENCE_STATE };
      await setDoc(sequenceRef, sequence);
    }

    return {
      settings,
      sequence,
      masters,
      challans,
      stats: computeDashboardStats(challans, masters),
    };
  },

  async createMaster(
    businessId: string,
    type: MasterType,
    payload: Record<string, unknown>
  ): Promise<{ record: unknown; masters: MastersCollection }> {
    const db = requireDb();
    const bid = requireBusinessId(businessId);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    if (type === 'customers') {
      const name = normalizeStr(payload.name);
      if (!name) throw new Error('Customer name is required.');

      const existingSnap = await getDocs(bizCollection(db, bid, 'customers'));
      const dup = existingSnap.docs
        .map((d) => d.data() as CustomerMaster)
        .find((c) => normalizeKey(c.name) === normalizeKey(name));
      if (dup) throw new Error(`Customer "${dup.name}" already exists.`);

      const record: CustomerMaster = {
        id,
        name,
        address: normalizeStr(payload.address),
        contactNumber: normalizeStr(payload.contactNumber),
        active: payload.active !== false,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(bizSubDoc(db, bid, 'customers', id), record);
      const masters = await fetchAllMasters(db, bid);
      return { record, masters };
    }

    if (type === 'makers') {
      const name = normalizeStr(payload.name);
      if (!name) throw new Error('Maker name is required.');

      const existingSnap = await getDocs(bizCollection(db, bid, 'makers'));
      const dup = existingSnap.docs
        .map((d) => d.data() as MakerMaster)
        .find((m) => normalizeKey(m.name) === normalizeKey(name));
      if (dup) throw new Error(`Maker "${dup.name}" already exists.`);

      const record: MakerMaster = {
        id,
        name,
        active: payload.active !== false,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(bizSubDoc(db, bid, 'makers', id), record);
      const masters = await fetchAllMasters(db, bid);
      return { record, masters };
    }

    if (type === 'packaging') {
      const name = normalizeStr(payload.name);
      if (!name) throw new Error('Packaging type is required.');

      const existingSnap = await getDocs(bizCollection(db, bid, 'packaging'));
      const dup = existingSnap.docs
        .map((d) => d.data() as PackagingMaster)
        .find((p) => normalizeKey(p.name) === normalizeKey(name));
      if (dup) throw new Error(`Packaging "${dup.name}" already exists.`);

      const record: PackagingMaster = {
        id,
        name,
        active: payload.active !== false,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(bizSubDoc(db, bid, 'packaging', id), record);
      const masters = await fetchAllMasters(db, bid);
      return { record, masters };
    }

    if (type === 'items') {
      const name = normalizeStr(payload.name);
      if (!name) throw new Error('Item name is required.');

      const jcNo = normalizeStr(payload.jcNo);
      const mkNo = normalizeStr(payload.mkNo);
      const partyName = normalizeStr(payload.partyName);
      const makerName = normalizeStr(payload.makerName);
      const fabric = normalizeStr(payload.fabric);

      const rawQty =
        payload.quantity === '' || payload.quantity === null || payload.quantity === undefined
          ? 0
          : Number(payload.quantity);
      if (!Number.isFinite(rawQty) || rawQty < 0) {
        throw new Error('Quantity must be a valid non-negative number.');
      }
      const quantity = roundQty(rawQty);

      const existingSnap = await getDocs(bizCollection(db, bid, 'items'));
      const newKey = itemIdentityKey({ name, jcNo, mkNo, partyName, makerName, fabric });
      const dup = existingSnap.docs
        .map((d) => normalizeItemRecord({ ...(d.data() as ItemMaster), id: d.id }))
        .find(
          (i) =>
            itemIdentityKey({
              name: i.name,
              jcNo: i.jcNo,
              mkNo: i.mkNo,
              partyName: i.partyName,
              makerName: i.makerName,
              fabric: i.fabric,
            }) === newKey
        );
      if (dup) {
        throw new Error(
          `An inventory item with these exact details ("${dup.name}") already exists. Edit or adjust its stock instead.`
        );
      }

      const record: ItemMaster = {
        id,
        name,
        jcNo,
        mkNo,
        partyName,
        makerName,
        fabric,
        quantity,
        active: payload.active !== false,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(bizSubDoc(db, bid, 'items', id), record);
      const masters = await fetchAllMasters(db, bid);
      return { record, masters };
    }

    throw new Error(`Unsupported master type: ${type}`);
  },

  async updateMaster(
    businessId: string,
    type: MasterType,
    id: string,
    payload: Record<string, unknown>
  ): Promise<{ record: unknown; masters: MastersCollection }> {
    const db = requireDb();
    const bid = requireBusinessId(businessId);
    const now = new Date().toISOString();

    if (type === 'customers') {
      const existingSnap = await getDocs(bizCollection(db, bid, 'customers'));
      const list = existingSnap.docs.map((d) => ({ ...(d.data() as CustomerMaster), id: d.id }));
      const current = list.find((c) => c.id === id);
      if (!current) throw new Error('Customer not found.');

      const name = payload.name !== undefined ? normalizeStr(payload.name) : current.name;
      if (!name) throw new Error('Customer name is required.');
      const dup = list.find((c) => c.id !== id && normalizeKey(c.name) === normalizeKey(name));
      if (dup) throw new Error(`Customer "${dup.name}" already exists.`);

      const updated: CustomerMaster = {
        ...current,
        name,
        address: payload.address !== undefined ? normalizeStr(payload.address) : current.address,
        contactNumber:
          payload.contactNumber !== undefined
            ? normalizeStr(payload.contactNumber)
            : current.contactNumber,
        active: payload.active !== undefined ? Boolean(payload.active) : current.active,
        updatedAt: now,
      };
      await setDoc(bizSubDoc(db, bid, 'customers', id), updated);
      const masters = await fetchAllMasters(db, bid);
      return { record: updated, masters };
    }

    if (type === 'makers' || type === 'packaging') {
      const existingSnap = await getDocs(bizCollection(db, bid, type));
      const list = existingSnap.docs.map((d) => ({
        ...(d.data() as MakerMaster | PackagingMaster),
        id: d.id,
      }));
      const current = list.find((x) => x.id === id);
      if (!current) throw new Error('Record not found.');

      const name = payload.name !== undefined ? normalizeStr(payload.name) : current.name;
      if (!name) throw new Error('Name is required.');
      const dup = list.find((x) => x.id !== id && normalizeKey(x.name) === normalizeKey(name));
      if (dup) throw new Error(`"${dup.name}" already exists.`);

      const updated = {
        ...current,
        name,
        active: payload.active !== undefined ? Boolean(payload.active) : current.active,
        updatedAt: now,
      };
      await setDoc(bizSubDoc(db, bid, type, id), updated);
      const masters = await fetchAllMasters(db, bid);
      return { record: updated, masters };
    }

    if (type === 'items') {
      const existingSnap = await getDocs(bizCollection(db, bid, 'items'));
      const list = existingSnap.docs.map((d) =>
        normalizeItemRecord({ ...(d.data() as ItemMaster), id: d.id })
      );
      const current = list.find((i) => i.id === id);
      if (!current) throw new Error('Inventory item not found.');

      const name = payload.name !== undefined ? normalizeStr(payload.name) : current.name;
      if (!name) throw new Error('Item name is required.');

      const jcNo = payload.jcNo !== undefined ? normalizeStr(payload.jcNo) : current.jcNo;
      const mkNo = payload.mkNo !== undefined ? normalizeStr(payload.mkNo) : current.mkNo;
      const partyName =
        payload.partyName !== undefined ? normalizeStr(payload.partyName) : current.partyName;
      const makerName =
        payload.makerName !== undefined ? normalizeStr(payload.makerName) : current.makerName;
      const fabric = payload.fabric !== undefined ? normalizeStr(payload.fabric) : current.fabric;

      let quantity = current.quantity;
      if (payload.quantity !== undefined) {
        const rawQty =
          payload.quantity === '' || payload.quantity === null ? 0 : Number(payload.quantity);
        if (!Number.isFinite(rawQty) || rawQty < 0) {
          throw new Error('Quantity must be a valid non-negative number.');
        }
        quantity = roundQty(rawQty);
      }

      const nextKey = itemIdentityKey({ name, jcNo, mkNo, partyName, makerName, fabric });
      const dup = list.find(
        (i) =>
          i.id !== id &&
          itemIdentityKey({
            name: i.name,
            jcNo: i.jcNo,
            mkNo: i.mkNo,
            partyName: i.partyName,
            makerName: i.makerName,
            fabric: i.fabric,
          }) === nextKey
      );
      if (dup) {
        throw new Error(
          `Another inventory item with these exact details ("${dup.name}") already exists.`
        );
      }

      const updated: ItemMaster = {
        ...current,
        name,
        jcNo,
        mkNo,
        partyName,
        makerName,
        fabric,
        quantity,
        active: payload.active !== undefined ? Boolean(payload.active) : current.active,
        updatedAt: now,
      };
      await setDoc(bizSubDoc(db, bid, 'items', id), updated);
      const masters = await fetchAllMasters(db, bid);
      return { record: updated, masters };
    }

    throw new Error(`Unsupported master type: ${type}`);
  },

  async deleteMaster(
    businessId: string,
    type: MasterType,
    id: string
  ): Promise<{ masters: MastersCollection }> {
    const db = requireDb();
    const bid = requireBusinessId(businessId);
    const targetRef = bizSubDoc(db, bid, type, id);
    const snap = await getDoc(targetRef);
    if (!snap.exists()) throw new Error('Record not found.');
    await deleteDoc(targetRef);
    const masters = await fetchAllMasters(db, bid);
    return { masters };
  },

  async adjustInventoryStock(
    businessId: string,
    id: string,
    delta: number
  ): Promise<{ record: ItemMaster; masters: MastersCollection }> {
    const db = requireDb();
    const bid = requireBusinessId(businessId);
    if (!Number.isFinite(delta) || delta === 0) {
      throw new Error('Stock adjustment quantity must be a non-zero number.');
    }

    const updatedRecord = await runTransaction(db, async (tx) => {
      const itemRef = bizSubDoc(db, bid, 'items', id);
      const snap = await tx.get(itemRef);
      if (!snap.exists()) throw new Error('Inventory item not found.');

      const current = normalizeItemRecord({ ...(snap.data() as ItemMaster), id: snap.id });
      const nextQty = roundQty(current.quantity + delta);
      if (nextQty < 0) {
        throw new Error(
          `Cannot reduce stock below 0. Available quantity for "${current.name}": ${current.quantity}.`
        );
      }

      const updated: ItemMaster = {
        ...current,
        quantity: nextQty,
        updatedAt: new Date().toISOString(),
      };
      tx.set(itemRef, updated);
      return updated;
    });

    const masters = await fetchAllMasters(db, bid);
    return { record: updatedRecord, masters };
  },

  async createChallan(
    businessId: string,
    payload: ChallanDraftPayload,
    idempotencyKey: string,
    userEmail: string
  ): Promise<{ challan: Challan; sequence: SequenceState; stats: DashboardStats; duplicate: boolean }> {
    const db = requireDb();
    const bid = requireBusinessId(businessId);

    if (!payload.date || !normalizeStr(payload.date)) {
      throw new Error('Challan date is required.');
    }
    if (!payload.customerId) {
      throw new Error('Please select a valid Customer.');
    }

    const { sanitized, totalQty, totalAmount } = sanitizeLineItems(payload.items || []);
    const hasAtLeastOneItem = sanitized.some(
      (row) => row.itemName || row.qty !== '' || row.jcNo || row.mkNo
    );
    if (!hasAtLeastOneItem) {
      throw new Error('Please enter at least one item row before saving.');
    }

    const requestedByItem = aggregateItemQuantities(sanitized);
    const itemIds = Array.from(requestedByItem.keys());
    const bagsText = normalizeStr(payload.bagsText);

    const txResult = await runTransaction(db, async (tx) => {
      const settingsRef = bizSubDoc(db, bid, APP_STATE_COLLECTION, SETTINGS_DOC_ID);
      const sequenceRef = bizSubDoc(db, bid, APP_STATE_COLLECTION, SEQUENCE_DOC_ID);
      const customerRef = bizSubDoc(db, bid, 'customers', payload.customerId);
      const makerRef = payload.makerId ? bizSubDoc(db, bid, 'makers', payload.makerId) : null;
      const packingRef = payload.packingId ? bizSubDoc(db, bid, 'packaging', payload.packingId) : null;
      const idempRef = idempotencyKey ? bizSubDoc(db, bid, IDEMPOTENCY_COLLECTION, idempotencyKey) : null;

      // 1. All reads MUST happen before any writes in Firestore transactions
      const [settingsSnap, sequenceSnap, customerSnap, makerSnap, packingSnap, idempSnap] =
        await Promise.all([
          tx.get(settingsRef),
          tx.get(sequenceRef),
          tx.get(customerRef),
          makerRef ? tx.get(makerRef) : Promise.resolve(null),
          packingRef ? tx.get(packingRef) : Promise.resolve(null),
          idempRef ? tx.get(idempRef) : Promise.resolve(null),
        ]);

      const sequence: SequenceState = sequenceSnap.exists()
        ? { ...DEFAULT_SEQUENCE_STATE, ...(sequenceSnap.data() as Partial<SequenceState>) }
        : { ...DEFAULT_SEQUENCE_STATE };

      if (idempSnap && idempSnap.exists()) {
        const existingId = (idempSnap.data() as { challanId?: string }).challanId;
        if (existingId) {
          const existingChallanSnap = await tx.get(bizSubDoc(db, bid, CHALLANS_COLLECTION, existingId));
          if (existingChallanSnap.exists()) {
            return {
              challan: { ...(existingChallanSnap.data() as Challan), id: existingChallanSnap.id },
              sequence,
              duplicate: true,
            };
          }
        }
      }

      if (!customerSnap.exists()) {
        throw new Error('Please select a valid Customer.');
      }

      const itemSnaps = await Promise.all(
        itemIds.map((id) => tx.get(bizSubDoc(db, bid, 'items', id)))
      );

      let candidate = Math.max(sequence.startingNumber, sequence.nextAvailableNumber);
      // Probe until an unissued challan number is found
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const issuedSnap = await tx.get(
          bizSubDoc(db, bid, ISSUED_NUMBERS_COLLECTION, String(candidate))
        );
        if (!issuedSnap.exists()) {
          break;
        }
        candidate += 1;
      }

      // 2. Validate inventory quantities
      const itemUpdates: Array<{ id: string; nextQuantity: number }> = [];
      for (let idx = 0; idx < itemIds.length; idx += 1) {
        const itemId = itemIds[idx];
        const requestedQty = requestedByItem.get(itemId) || 0;
        const itemSnap = itemSnaps[idx];
        if (!itemSnap.exists()) {
          throw new Error('One of the selected inventory items no longer exists.');
        }
        const invItem = normalizeItemRecord({ ...(itemSnap.data() as ItemMaster), id: itemSnap.id });
        const remaining = roundQty(invItem.quantity - requestedQty);
        if (remaining < -1e-9) {
          throw new Error(
            `Insufficient inventory for "${invItem.name}"${invItem.jcNo ? ` (JC: ${invItem.jcNo})` : ''}. Available: ${invItem.quantity}, Requested: ${requestedQty}.`
          );
        }
        itemUpdates.push({ id: itemId, nextQuantity: Math.max(0, remaining) });
      }

      const settings: BusinessSettings = settingsSnap.exists()
        ? { ...DEFAULT_BUSINESS_SETTINGS, ...(settingsSnap.data() as Partial<BusinessSettings>) }
        : { ...DEFAULT_BUSINESS_SETTINGS };

      const customer = { ...(customerSnap.data() as CustomerMaster), id: customerSnap.id };
      const maker =
        makerSnap && makerSnap.exists()
          ? { ...(makerSnap.data() as MakerMaster), id: makerSnap.id }
          : undefined;
      const packing =
        packingSnap && packingSnap.exists()
          ? { ...(packingSnap.data() as PackagingMaster), id: packingSnap.id }
          : undefined;

      const allocatedNumber = candidate;
      const now = new Date().toISOString();
      const challanId = `ch_${allocatedNumber}_${crypto.randomUUID().slice(0, 8)}`;

      const challan: Challan = {
        id: challanId,
        challanNumber: allocatedNumber,
        date: normalizeStr(payload.date),
        customerId: customer.id,
        customerSnapshot: {
          id: customer.id,
          name: customer.name,
          address: customer.address || '',
          contactNumber: customer.contactNumber || '',
        },
        makerId: maker?.id || '',
        makerSnapshot: {
          id: maker?.id || '',
          name: maker?.name || '',
        },
        packingId: packing?.id || '',
        packingSnapshot: {
          id: packing?.id || '',
          name: packing?.name || '',
        },
        bagsId: '',
        bagsSnapshot: {
          id: '',
          name: bagsText,
        },
        items: sanitized,
        totalQty,
        totalAmount,
        status: 'Issued',
        businessSnapshot: { ...settings },
        createdAt: now,
        updatedAt: now,
        createdBy: userEmail || 'owner@fabriqbilling.local',
      };

      const nextSequence: SequenceState = {
        startingNumber: sequence.startingNumber,
        lastAllocatedNumber: allocatedNumber,
        nextAvailableNumber: allocatedNumber + 1,
      };

      // 3. Apply all writes atomically
      if (!settingsSnap.exists()) {
        tx.set(settingsRef, settings);
      }

      for (const upd of itemUpdates) {
        tx.update(bizSubDoc(db, bid, 'items', upd.id), {
          quantity: upd.nextQuantity,
          updatedAt: now,
        });
      }

      tx.set(bizSubDoc(db, bid, CHALLANS_COLLECTION, challanId), challan);
      tx.set(bizSubDoc(db, bid, ISSUED_NUMBERS_COLLECTION, String(allocatedNumber)), {
        challanNumber: allocatedNumber,
        challanId,
        issuedAt: now,
        deleted: false,
      });
      tx.set(sequenceRef, nextSequence);

      if (idempRef) {
        tx.set(idempRef, { challanId, createdAt: now });
      }

      return { challan, sequence: nextSequence, duplicate: false };
    });

    const stats = await fetchStatsSnapshot(db, bid);
    return { ...txResult, stats };
  },

  async updateChallan(
    businessId: string,
    id: string,
    payload: ChallanDraftPayload
  ): Promise<{ challan: Challan; stats: DashboardStats }> {
    const db = requireDb();
    const bid = requireBusinessId(businessId);
    const { sanitized, totalQty, totalAmount } = sanitizeLineItems(payload.items || []);
    const hasAtLeastOneItem = sanitized.some(
      (row) => row.itemName || row.qty !== '' || row.jcNo || row.mkNo
    );
    if (!hasAtLeastOneItem) {
      throw new Error('Please enter at least one item row before saving.');
    }

    const bagsText = normalizeStr(payload.bagsText);

    const updatedChallan = await runTransaction(db, async (tx) => {
      const challanRef = bizSubDoc(db, bid, CHALLANS_COLLECTION, id);
      const existingSnap = await tx.get(challanRef);
      if (!existingSnap.exists()) {
        throw new Error('Challan not found.');
      }

      const existing = { ...(existingSnap.data() as Challan), id: existingSnap.id };

      const customerRef = payload.customerId ? bizSubDoc(db, bid, 'customers', payload.customerId) : null;
      const makerRef = payload.makerId ? bizSubDoc(db, bid, 'makers', payload.makerId) : null;
      const packingRef = payload.packingId ? bizSubDoc(db, bid, 'packaging', payload.packingId) : null;

      const prevUsage = aggregateItemQuantities(existing.items || []);
      const nextUsage = aggregateItemQuantities(sanitized);
      const changedItemIds = Array.from(new Set([...prevUsage.keys(), ...nextUsage.keys()])).filter(
        (itemId) => roundQty((nextUsage.get(itemId) || 0) - (prevUsage.get(itemId) || 0)) !== 0
      );

      const [customerSnap, makerSnap, packingSnap, ...itemSnaps] = await Promise.all([
        customerRef ? tx.get(customerRef) : Promise.resolve(null),
        makerRef ? tx.get(makerRef) : Promise.resolve(null),
        packingRef ? tx.get(packingRef) : Promise.resolve(null),
        ...changedItemIds.map((itemId) => tx.get(bizSubDoc(db, bid, 'items', itemId))),
      ]);

      const customer =
        customerSnap && customerSnap.exists()
          ? { ...(customerSnap.data() as CustomerMaster), id: customerSnap.id }
          : undefined;
      if (!customer && !existing.customerSnapshot.name) {
        throw new Error('Customer is required.');
      }

      const maker =
        makerSnap && makerSnap.exists()
          ? { ...(makerSnap.data() as MakerMaster), id: makerSnap.id }
          : undefined;
      const packing =
        packingSnap && packingSnap.exists()
          ? { ...(packingSnap.data() as PackagingMaster), id: packingSnap.id }
          : undefined;

      const inventoryUpdates: Array<{ id: string; nextQuantity: number }> = [];
      for (let idx = 0; idx < changedItemIds.length; idx += 1) {
        const itemId = changedItemIds[idx];
        const prevQty = prevUsage.get(itemId) || 0;
        const nextQty = nextUsage.get(itemId) || 0;
        const delta = roundQty(nextQty - prevQty);
        const itemSnap = itemSnaps[idx];

        if (!itemSnap.exists()) {
          if (delta > 0) {
            throw new Error('Cannot increase quantity for a deleted inventory item.');
          }
          continue;
        }

        const invItem = normalizeItemRecord({ ...(itemSnap.data() as ItemMaster), id: itemSnap.id });
        const resultingQty = roundQty(invItem.quantity - delta);
        if (resultingQty < -1e-9) {
          const maxAllowed = roundQty(invItem.quantity + prevQty);
          throw new Error(
            `Insufficient inventory for "${invItem.name}"${invItem.jcNo ? ` (JC: ${invItem.jcNo})` : ''}. Maximum available for this challan: ${maxAllowed}, Requested: ${nextQty}.`
          );
        }
        inventoryUpdates.push({ id: itemId, nextQuantity: Math.max(0, resultingQty) });
      }

      const now = new Date().toISOString();
      for (const upd of inventoryUpdates) {
        tx.update(bizSubDoc(db, bid, 'items', upd.id), {
          quantity: upd.nextQuantity,
          updatedAt: now,
        });
      }

      const updated: Challan = {
        ...existing,
        challanNumber: existing.challanNumber,
        createdAt: existing.createdAt,
        date: normalizeStr(payload.date) || existing.date,
        customerId: customer?.id || existing.customerId,
        customerSnapshot: customer
          ? {
              id: customer.id,
              name: customer.name,
              address: customer.address || '',
              contactNumber: customer.contactNumber || '',
            }
          : existing.customerSnapshot,
        makerId: payload.makerId ? maker?.id || existing.makerId : '',
        makerSnapshot: payload.makerId
          ? maker
            ? { id: maker.id, name: maker.name }
            : existing.makerSnapshot
          : { id: '', name: '' },
        packingId: payload.packingId ? packing?.id || existing.packingId : '',
        packingSnapshot: payload.packingId
          ? packing
            ? { id: packing.id, name: packing.name }
            : existing.packingSnapshot
          : { id: '', name: '' },
        bagsId: '',
        bagsSnapshot: {
          id: '',
          name: bagsText,
        },
        items: sanitized,
        totalQty,
        totalAmount,
        status: 'Updated',
        updatedAt: now,
      };

      tx.set(challanRef, updated);
      return updated;
    });

    const stats = await fetchStatsSnapshot(db, bid);
    return { challan: updatedChallan, stats };
  },

  async deleteChallan(businessId: string, id: string): Promise<{ stats: DashboardStats }> {
    const db = requireDb();
    const bid = requireBusinessId(businessId);

    await runTransaction(db, async (tx) => {
      const challanRef = bizSubDoc(db, bid, CHALLANS_COLLECTION, id);
      const challanSnap = await tx.get(challanRef);
      if (!challanSnap.exists()) {
        throw new Error('Challan not found.');
      }

      const removed = { ...(challanSnap.data() as Challan), id: challanSnap.id };
      const usedByItem = aggregateItemQuantities(removed.items || []);
      const itemIds = Array.from(usedByItem.keys());
      const issuedRef = bizSubDoc(db, bid, ISSUED_NUMBERS_COLLECTION, String(removed.challanNumber));

      const [issuedSnap, ...itemSnaps] = await Promise.all([
        tx.get(issuedRef),
        ...itemIds.map((itemId) => tx.get(bizSubDoc(db, bid, 'items', itemId))),
      ]);

      const now = new Date().toISOString();
      for (let idx = 0; idx < itemIds.length; idx += 1) {
        const itemId = itemIds[idx];
        const qty = usedByItem.get(itemId) || 0;
        const itemSnap = itemSnaps[idx];
        if (itemSnap.exists()) {
          const invItem = normalizeItemRecord({
            ...(itemSnap.data() as ItemMaster),
            id: itemSnap.id,
          });
          tx.update(bizSubDoc(db, bid, 'items', itemId), {
            quantity: roundQty(invItem.quantity + qty),
            updatedAt: now,
          });
        }
      }

      tx.delete(challanRef);

      const existingIssued = issuedSnap.exists()
        ? (issuedSnap.data() as { issuedAt?: string })
        : undefined;
      tx.set(issuedRef, {
        challanNumber: removed.challanNumber,
        challanId: removed.id,
        issuedAt: existingIssued?.issuedAt || removed.createdAt,
        deleted: true,
      });
    });

    const stats = await fetchStatsSnapshot(db, bid);
    return { stats };
  },

  async updateSettings(
    businessId: string,
    payload: {
      settings?: Partial<BusinessSettings>;
      startingNumber?: number;
      confirmStartingNumberChange?: boolean;
    }
  ): Promise<{ settings: BusinessSettings; sequence: SequenceState }> {
    const db = requireDb();
    const bid = requireBusinessId(businessId);

    let issuedNumbers: number[] = [];
    if (payload.startingNumber !== undefined) {
      const issuedSnap = await getDocs(bizCollection(db, bid, ISSUED_NUMBERS_COLLECTION));
      issuedNumbers = issuedSnap.docs.map((d) => Number(d.id) || 0);
    }

    return runTransaction(db, async (tx) => {
      const settingsRef = bizSubDoc(db, bid, APP_STATE_COLLECTION, SETTINGS_DOC_ID);
      const sequenceRef = bizSubDoc(db, bid, APP_STATE_COLLECTION, SEQUENCE_DOC_ID);

      const [settingsSnap, sequenceSnap] = await Promise.all([
        tx.get(settingsRef),
        tx.get(sequenceRef),
      ]);

      let nextSettings: BusinessSettings = settingsSnap.exists()
        ? { ...DEFAULT_BUSINESS_SETTINGS, ...(settingsSnap.data() as Partial<BusinessSettings>) }
        : { ...DEFAULT_BUSINESS_SETTINGS };

      let nextSequence: SequenceState = sequenceSnap.exists()
        ? { ...DEFAULT_SEQUENCE_STATE, ...(sequenceSnap.data() as Partial<SequenceState>) }
        : { ...DEFAULT_SEQUENCE_STATE };

      if (payload.settings) {
        const s = payload.settings;
        nextSettings = {
          ...nextSettings,
          businessName:
            s.businessName !== undefined
              ? normalizeStr(s.businessName)
              : nextSettings.businessName,
          tagline: s.tagline !== undefined ? normalizeStr(s.tagline) : nextSettings.tagline,
          address: s.address !== undefined ? normalizeStr(s.address) : nextSettings.address,
          proprietorName:
            s.proprietorName !== undefined
              ? normalizeStr(s.proprietorName)
              : nextSettings.proprietorName,
          signatoryTitle:
            s.signatoryTitle !== undefined
              ? normalizeStr(s.signatoryTitle)
              : nextSettings.signatoryTitle,
          logoDataUrl: s.logoDataUrl !== undefined ? s.logoDataUrl : nextSettings.logoDataUrl,
          defaultItemRows:
            s.defaultItemRows !== undefined
              ? Math.min(50, Math.max(5, Math.floor(Number(s.defaultItemRows) || 15)))
              : nextSettings.defaultItemRows,
        };
      }

      if (payload.startingNumber !== undefined) {
        const requestedStart = Math.floor(Number(payload.startingNumber));
        if (Number.isNaN(requestedStart) || requestedStart < 1) {
          throw new Error('Starting Challan Number must be a positive integer.');
        }

        if (requestedStart !== nextSequence.startingNumber) {
          const hasIssued =
            nextSequence.lastAllocatedNumber !== null || issuedNumbers.length > 0;

          if (hasIssued) {
            if (!payload.confirmStartingNumberChange) {
              throw new Error(
                'Administrator confirmation is required to change the starting challan number after issuance has begun.'
              );
            }

            const highestIssued = Math.max(
              nextSequence.lastAllocatedNumber || 0,
              ...issuedNumbers
            );

            if (requestedStart <= highestIssued) {
              throw new Error(
                `Starting number cannot be ${requestedStart} because challan numbers up to ${highestIssued} have already been issued.`
              );
            }

            nextSequence = {
              ...nextSequence,
              startingNumber: requestedStart,
              nextAvailableNumber: Math.max(nextSequence.nextAvailableNumber, requestedStart),
            };
          } else {
            nextSequence = {
              ...nextSequence,
              startingNumber: requestedStart,
              nextAvailableNumber: requestedStart,
            };
          }
        }
      }

      tx.set(settingsRef, nextSettings);
      tx.set(sequenceRef, nextSequence);
      return { settings: nextSettings, sequence: nextSequence };
    });
  },

  async getBusinessByOwnerId(ownerId: string): Promise<RegisteredBusiness | null> {
    const db = requireDb();
    const uid = normalizeStr(ownerId);
    if (!uid) return null;

    const q = query(
      collection(db, BUSINESSES_COLLECTION),
      where('ownerId', '==', uid),
      limit(1)
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;

    const d = snap.docs[0];
    const data = d.data() as Partial<RegisteredBusiness>;
    return {
      id: d.id,
      ownerId: data.ownerId || uid,
      ownerEmail: data.ownerEmail || '',
      ownerName: data.ownerName || '',
      businessName: data.businessName || 'Unnamed Business',
      tagline: data.tagline || '',
      address: data.address || '',
      proprietorName: data.proprietorName || '',
      signatoryTitle: data.signatoryTitle || DEFAULT_BUSINESS_SETTINGS.signatoryTitle,
      contactNumber: data.contactNumber || '',
      logoDataUrl: data.logoDataUrl ?? null,
      status: data.status === 'Inactive' ? 'Inactive' : 'Active',
      challansCount: typeof data.challansCount === 'number' ? data.challansCount : 0,
      totalBilledAmount: typeof data.totalBilledAmount === 'number' ? data.totalBilledAmount : 0,
      totalQuantity: typeof data.totalQuantity === 'number' ? data.totalQuantity : 0,
      customersCount: typeof data.customersCount === 'number' ? data.customersCount : 0,
      itemsCount: typeof data.itemsCount === 'number' ? data.itemsCount : 0,
      lastLoginAt: data.lastLoginAt || data.updatedAt || data.createdAt || '',
      createdAt: data.createdAt || '',
      updatedAt: data.updatedAt || '',
    };
  },

  async createBusinessForOwner(params: {
    ownerId: string;
    ownerEmail: string;
    ownerName: string;
    businessName: string;
    address?: string;
    proprietorName?: string;
    contactNumber?: string;
    tagline?: string;
    signatoryTitle?: string;
    logoDataUrl?: string | null;
    startingNumber?: number;
    defaultItemRows?: number;
  }): Promise<RegisteredBusiness> {
    const db = requireDb();
    const ownerId = normalizeStr(params.ownerId);
    if (!ownerId) throw new Error('Authenticated user ID is required to create a business.');

    const existing = await this.getBusinessByOwnerId(ownerId);
    if (existing) {
      return existing;
    }

    const businessName = normalizeStr(params.businessName);
    if (!businessName) throw new Error('Business name is required.');

    const businessId = `biz_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const now = new Date().toISOString();
    const proprietorName =
      normalizeStr(params.proprietorName) || normalizeStr(params.ownerName) || businessName;
    const address = normalizeStr(params.address);
    const tagline = normalizeStr(params.tagline);
    const signatoryTitle = normalizeStr(params.signatoryTitle) || 'Authorised Signatory/Prop';
    const logoDataUrl = params.logoDataUrl ?? null;
    const startingNumber =
      params.startingNumber && Number.isFinite(params.startingNumber) && params.startingNumber >= 1
        ? Math.floor(params.startingNumber)
        : DEFAULT_SEQUENCE_STATE.startingNumber;
    const defaultItemRows =
      params.defaultItemRows && Number.isFinite(params.defaultItemRows)
        ? Math.min(50, Math.max(5, Math.floor(params.defaultItemRows)))
        : DEFAULT_BUSINESS_SETTINGS.defaultItemRows;

    const record: RegisteredBusiness = {
      id: businessId,
      ownerId,
      ownerEmail: normalizeStr(params.ownerEmail),
      ownerName: normalizeStr(params.ownerName) || proprietorName,
      businessName,
      tagline,
      address,
      proprietorName,
      signatoryTitle,
      contactNumber: normalizeStr(params.contactNumber),
      logoDataUrl,
      status: 'Active',
      challansCount: 0,
      totalBilledAmount: 0,
      totalQuantity: 0,
      customersCount: 0,
      itemsCount: 0,
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now,
    };

    const initialSettings: BusinessSettings = {
      ...DEFAULT_BUSINESS_SETTINGS,
      businessName,
      tagline,
      address,
      proprietorName,
      signatoryTitle,
      logoDataUrl,
      defaultItemRows,
    };

    const initialSequence: SequenceState = {
      startingNumber,
      nextAvailableNumber: startingNumber,
      lastAllocatedNumber: null,
    };

    await setDoc(bizDoc(db, businessId), record);
    await Promise.all([
      setDoc(bizSubDoc(db, businessId, APP_STATE_COLLECTION, SETTINGS_DOC_ID), initialSettings),
      setDoc(bizSubDoc(db, businessId, APP_STATE_COLLECTION, SEQUENCE_DOC_ID), initialSequence),
    ]);

    return record;
  },

  async syncBusinessUsage(
    businessId: string,
    settings: BusinessSettings,
    stats?: DashboardStats
  ): Promise<void> {
    const db = requireDb();
    const bid = requireBusinessId(businessId);
    const ref = bizDoc(db, bid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;

    const existing = snap.data() as RegisteredBusiness;
    const now = new Date().toISOString();
    await setDoc(ref, {
      ...existing,
      id: bid,
      ownerId: existing.ownerId,
      businessName: normalizeStr(settings.businessName) || existing.businessName,
      tagline: normalizeStr(settings.tagline),
      address: normalizeStr(settings.address),
      proprietorName: normalizeStr(settings.proprietorName) || existing.proprietorName,
      signatoryTitle: normalizeStr(settings.signatoryTitle) || existing.signatoryTitle,
      logoDataUrl: settings.logoDataUrl ?? existing.logoDataUrl ?? null,
      challansCount: stats ? stats.totalChallans : (existing.challansCount ?? 0),
      totalBilledAmount: stats ? stats.totalAmount : (existing.totalBilledAmount ?? 0),
      totalQuantity: stats ? stats.totalQuantity : (existing.totalQuantity ?? 0),
      customersCount: stats ? stats.totalCustomers : (existing.customersCount ?? 0),
      itemsCount: stats ? stats.totalItems : (existing.itemsCount ?? 0),
      lastLoginAt: now,
      updatedAt: now,
    });
  },

  async listRegisteredBusinesses(): Promise<RegisteredBusiness[]> {
    const db = requireDb();
    const snap = await getDocs(collection(db, BUSINESSES_COLLECTION));
    const list = snap.docs.map((d) => {
      const data = d.data() as Partial<RegisteredBusiness>;
      return {
        id: d.id,
        ownerId: data.ownerId || d.id,
        ownerEmail: data.ownerEmail || '',
        ownerName: data.ownerName || '',
        businessName: data.businessName || 'Unnamed Business',
        tagline: data.tagline || '',
        address: data.address || '',
        proprietorName: data.proprietorName || '',
        signatoryTitle: data.signatoryTitle || '',
        contactNumber: data.contactNumber || '',
        logoDataUrl: data.logoDataUrl ?? null,
        status: data.status === 'Inactive' ? 'Inactive' : 'Active',
        challansCount: typeof data.challansCount === 'number' ? data.challansCount : 0,
        totalBilledAmount: typeof data.totalBilledAmount === 'number' ? data.totalBilledAmount : 0,
        totalQuantity: typeof data.totalQuantity === 'number' ? data.totalQuantity : 0,
        customersCount: typeof data.customersCount === 'number' ? data.customersCount : 0,
        itemsCount: typeof data.itemsCount === 'number' ? data.itemsCount : 0,
        lastLoginAt: data.lastLoginAt || data.updatedAt || data.createdAt || '',
        createdAt: data.createdAt || '',
        updatedAt: data.updatedAt || '',
      } satisfies RegisteredBusiness;
    });
    return list.sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  },

  async createRegisteredBusiness(payload: {
    businessName: string;
    proprietorName?: string;
    ownerName?: string;
    ownerEmail: string;
    contactNumber?: string;
    address?: string;
    tagline?: string;
    signatoryTitle?: string;
    status?: 'Active' | 'Inactive';
  }): Promise<RegisteredBusiness> {
    const db = requireDb();
    const businessName = normalizeStr(payload.businessName);
    const ownerEmail = normalizeStr(payload.ownerEmail);
    if (!businessName) throw new Error('Business name is required.');
    if (!ownerEmail) throw new Error('Owner email is required.');

    const existing = await this.listRegisteredBusinesses();
    const dup = existing.find(
      (b) => normalizeKey(b.ownerEmail) === normalizeKey(ownerEmail)
    );
    if (dup) {
      throw new Error(`A business with email "${dup.ownerEmail}" is already registered.`);
    }

    const id = `biz_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const now = new Date().toISOString();
    const record: RegisteredBusiness = {
      id,
      ownerId: id,
      ownerEmail,
      ownerName: normalizeStr(payload.ownerName) || normalizeStr(payload.proprietorName) || businessName,
      businessName,
      tagline: normalizeStr(payload.tagline),
      address: normalizeStr(payload.address),
      proprietorName: normalizeStr(payload.proprietorName) || businessName,
      signatoryTitle: normalizeStr(payload.signatoryTitle) || 'Authorised Signatory/Prop',
      contactNumber: normalizeStr(payload.contactNumber),
      logoDataUrl: null,
      status: payload.status === 'Inactive' ? 'Inactive' : 'Active',
      lastLoginAt: '',
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(doc(db, BUSINESSES_COLLECTION, id), record);
    return record;
  },

  async updateRegisteredBusiness(
    id: string,
    payload: Partial<Omit<RegisteredBusiness, 'id' | 'createdAt'>>
  ): Promise<RegisteredBusiness> {
    const db = requireDb();
    const bizRef = doc(db, BUSINESSES_COLLECTION, id);
    const snap = await getDoc(bizRef);
    if (!snap.exists()) {
      throw new Error('Registered business not found.');
    }
    const current = snap.data() as RegisteredBusiness;
    const now = new Date().toISOString();
    const updated: RegisteredBusiness = {
      ...current,
      ...payload,
      id,
      businessName:
        payload.businessName !== undefined
          ? normalizeStr(payload.businessName) || current.businessName
          : current.businessName,
      ownerEmail:
        payload.ownerEmail !== undefined ? normalizeStr(payload.ownerEmail) : current.ownerEmail,
      ownerName:
        payload.ownerName !== undefined ? normalizeStr(payload.ownerName) : current.ownerName,
      proprietorName:
        payload.proprietorName !== undefined
          ? normalizeStr(payload.proprietorName)
          : current.proprietorName,
      address: payload.address !== undefined ? normalizeStr(payload.address) : current.address,
      tagline: payload.tagline !== undefined ? normalizeStr(payload.tagline) : current.tagline,
      signatoryTitle:
        payload.signatoryTitle !== undefined
          ? normalizeStr(payload.signatoryTitle)
          : current.signatoryTitle,
      contactNumber:
        payload.contactNumber !== undefined
          ? normalizeStr(payload.contactNumber)
          : current.contactNumber,
      updatedAt: now,
    };
    await setDoc(bizRef, updated);
    return updated;
  },
};
