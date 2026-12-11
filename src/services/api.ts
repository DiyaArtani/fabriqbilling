import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  setDoc,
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
  SequenceState,
} from '../types/challan';
import { requireDb } from './firebase';

const APP_STATE_COLLECTION = 'app_state';
const SETTINGS_DOC_ID = 'settings';
const SEQUENCE_DOC_ID = 'sequence';
const CHALLANS_COLLECTION = 'challans';
const ISSUED_NUMBERS_COLLECTION = 'issuedChallanNumbers';
const IDEMPOTENCY_COLLECTION = 'idempotencyLedger';

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
  businessName: 'Soham',
  tagline: 'HAR HAR MAHADEV',
  address: 'ULHASNAGAR 421005',
  proprietorName: 'Soham Washers',
  signatoryTitle: 'Authorised Signatory/Prop',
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

async function fetchAllMasters(db: Firestore): Promise<MastersCollection> {
  const [customersSnap, makersSnap, packagingSnap, itemsSnap] = await Promise.all([
    getDocs(collection(db, 'customers')),
    getDocs(collection(db, 'makers')),
    getDocs(collection(db, 'packaging')),
    getDocs(collection(db, 'items')),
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

async function fetchAllChallans(db: Firestore): Promise<Challan[]> {
  const challansSnap = await getDocs(collection(db, CHALLANS_COLLECTION));
  const list = challansSnap.docs.map((d) => ({ ...(d.data() as Challan), id: d.id }));
  return sortChallansNewestFirst(list);
}

async function fetchStatsSnapshot(db: Firestore): Promise<DashboardStats> {
  const [challans, masters] = await Promise.all([fetchAllChallans(db), fetchAllMasters(db)]);
  return computeDashboardStats(challans, masters);
}

export const api = {
  async bootstrap(): Promise<BootstrapResponse> {
    const db = requireDb();
    const settingsRef = doc(db, APP_STATE_COLLECTION, SETTINGS_DOC_ID);
    const sequenceRef = doc(db, APP_STATE_COLLECTION, SEQUENCE_DOC_ID);

    const [settingsSnap, sequenceSnap, masters, challans] = await Promise.all([
      getDoc(settingsRef),
      getDoc(sequenceRef),
      fetchAllMasters(db),
      fetchAllChallans(db),
    ]);

    let settings: BusinessSettings;
    if (settingsSnap.exists()) {
      settings = { ...DEFAULT_BUSINESS_SETTINGS, ...(settingsSnap.data() as Partial<BusinessSettings>) };
    } else {
      settings = { ...DEFAULT_BUSINESS_SETTINGS };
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
    type: MasterType,
    payload: Record<string, unknown>
  ): Promise<{ record: unknown; masters: MastersCollection }> {
    const db = requireDb();
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    if (type === 'customers') {
      const name = normalizeStr(payload.name);
      if (!name) throw new Error('Customer name is required.');

      const existingSnap = await getDocs(collection(db, 'customers'));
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
      await setDoc(doc(db, 'customers', id), record);
      const masters = await fetchAllMasters(db);
      return { record, masters };
    }

    if (type === 'makers') {
      const name = normalizeStr(payload.name);
      if (!name) throw new Error('Maker name is required.');

      const existingSnap = await getDocs(collection(db, 'makers'));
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
      await setDoc(doc(db, 'makers', id), record);
      const masters = await fetchAllMasters(db);
      return { record, masters };
    }

    if (type === 'packaging') {
      const name = normalizeStr(payload.name);
      if (!name) throw new Error('Packaging type is required.');

      const existingSnap = await getDocs(collection(db, 'packaging'));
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
      await setDoc(doc(db, 'packaging', id), record);
      const masters = await fetchAllMasters(db);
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

      const existingSnap = await getDocs(collection(db, 'items'));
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
      await setDoc(doc(db, 'items', id), record);
      const masters = await fetchAllMasters(db);
      return { record, masters };
    }

    throw new Error(`Unsupported master type: ${type}`);
  },

  async updateMaster(
    type: MasterType,
    id: string,
    payload: Record<string, unknown>
  ): Promise<{ record: unknown; masters: MastersCollection }> {
    const db = requireDb();
    const now = new Date().toISOString();

    if (type === 'customers') {
      const existingSnap = await getDocs(collection(db, 'customers'));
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
      await setDoc(doc(db, 'customers', id), updated);
      const masters = await fetchAllMasters(db);
      return { record: updated, masters };
    }

    if (type === 'makers' || type === 'packaging') {
      const existingSnap = await getDocs(collection(db, type));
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
      await setDoc(doc(db, type, id), updated);
      const masters = await fetchAllMasters(db);
      return { record: updated, masters };
    }

    if (type === 'items') {
      const existingSnap = await getDocs(collection(db, 'items'));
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
      await setDoc(doc(db, 'items', id), updated);
      const masters = await fetchAllMasters(db);
      return { record: updated, masters };
    }

    throw new Error(`Unsupported master type: ${type}`);
  },

  async deleteMaster(type: MasterType, id: string): Promise<{ masters: MastersCollection }> {
    const db = requireDb();
    const targetRef = doc(db, type, id);
    const snap = await getDoc(targetRef);
    if (!snap.exists()) throw new Error('Record not found.');
    await deleteDoc(targetRef);
    const masters = await fetchAllMasters(db);
    return { masters };
  },

  async adjustInventoryStock(
    id: string,
    delta: number
  ): Promise<{ record: ItemMaster; masters: MastersCollection }> {
    const db = requireDb();
    if (!Number.isFinite(delta) || delta === 0) {
      throw new Error('Stock adjustment quantity must be a non-zero number.');
    }

    const updatedRecord = await runTransaction(db, async (tx) => {
      const itemRef = doc(db, 'items', id);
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

    const masters = await fetchAllMasters(db);
    return { record: updatedRecord, masters };
  },

  async createChallan(
    payload: ChallanDraftPayload,
    idempotencyKey: string,
    userEmail: string
  ): Promise<{ challan: Challan; sequence: SequenceState; stats: DashboardStats; duplicate: boolean }> {
    const db = requireDb();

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
      const settingsRef = doc(db, APP_STATE_COLLECTION, SETTINGS_DOC_ID);
      const sequenceRef = doc(db, APP_STATE_COLLECTION, SEQUENCE_DOC_ID);
      const customerRef = doc(db, 'customers', payload.customerId);
      const makerRef = payload.makerId ? doc(db, 'makers', payload.makerId) : null;
      const packingRef = payload.packingId ? doc(db, 'packaging', payload.packingId) : null;
      const idempRef = idempotencyKey ? doc(db, IDEMPOTENCY_COLLECTION, idempotencyKey) : null;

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
          const existingChallanSnap = await tx.get(doc(db, CHALLANS_COLLECTION, existingId));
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

      const itemSnaps = await Promise.all(itemIds.map((id) => tx.get(doc(db, 'items', id))));

      let candidate = Math.max(sequence.startingNumber, sequence.nextAvailableNumber);
      // Probe until an unissued challan number is found
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const issuedSnap = await tx.get(doc(db, ISSUED_NUMBERS_COLLECTION, String(candidate)));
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
        tx.update(doc(db, 'items', upd.id), {
          quantity: upd.nextQuantity,
          updatedAt: now,
        });
      }

      tx.set(doc(db, CHALLANS_COLLECTION, challanId), challan);
      tx.set(doc(db, ISSUED_NUMBERS_COLLECTION, String(allocatedNumber)), {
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

    const stats = await fetchStatsSnapshot(db);
    return { ...txResult, stats };
  },

  async updateChallan(
    id: string,
    payload: ChallanDraftPayload
  ): Promise<{ challan: Challan; stats: DashboardStats }> {
    const db = requireDb();
    const { sanitized, totalQty, totalAmount } = sanitizeLineItems(payload.items || []);
    const hasAtLeastOneItem = sanitized.some(
      (row) => row.itemName || row.qty !== '' || row.jcNo || row.mkNo
    );
    if (!hasAtLeastOneItem) {
      throw new Error('Please enter at least one item row before saving.');
    }

    const bagsText = normalizeStr(payload.bagsText);

    const updatedChallan = await runTransaction(db, async (tx) => {
      const challanRef = doc(db, CHALLANS_COLLECTION, id);
      const existingSnap = await tx.get(challanRef);
      if (!existingSnap.exists()) {
        throw new Error('Challan not found.');
      }

      const existing = { ...(existingSnap.data() as Challan), id: existingSnap.id };

      const customerRef = payload.customerId ? doc(db, 'customers', payload.customerId) : null;
      const makerRef = payload.makerId ? doc(db, 'makers', payload.makerId) : null;
      const packingRef = payload.packingId ? doc(db, 'packaging', payload.packingId) : null;

      const prevUsage = aggregateItemQuantities(existing.items || []);
      const nextUsage = aggregateItemQuantities(sanitized);
      const changedItemIds = Array.from(new Set([...prevUsage.keys(), ...nextUsage.keys()])).filter(
        (itemId) => roundQty((nextUsage.get(itemId) || 0) - (prevUsage.get(itemId) || 0)) !== 0
      );

      const [customerSnap, makerSnap, packingSnap, ...itemSnaps] = await Promise.all([
        customerRef ? tx.get(customerRef) : Promise.resolve(null),
        makerRef ? tx.get(makerRef) : Promise.resolve(null),
        packingRef ? tx.get(packingRef) : Promise.resolve(null),
        ...changedItemIds.map((itemId) => tx.get(doc(db, 'items', itemId))),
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
        tx.update(doc(db, 'items', upd.id), {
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

    const stats = await fetchStatsSnapshot(db);
    return { challan: updatedChallan, stats };
  },

  async deleteChallan(id: string): Promise<{ stats: DashboardStats }> {
    const db = requireDb();

    await runTransaction(db, async (tx) => {
      const challanRef = doc(db, CHALLANS_COLLECTION, id);
      const challanSnap = await tx.get(challanRef);
      if (!challanSnap.exists()) {
        throw new Error('Challan not found.');
      }

      const removed = { ...(challanSnap.data() as Challan), id: challanSnap.id };
      const usedByItem = aggregateItemQuantities(removed.items || []);
      const itemIds = Array.from(usedByItem.keys());
      const issuedRef = doc(db, ISSUED_NUMBERS_COLLECTION, String(removed.challanNumber));

      const [issuedSnap, ...itemSnaps] = await Promise.all([
        tx.get(issuedRef),
        ...itemIds.map((itemId) => tx.get(doc(db, 'items', itemId))),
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
          tx.update(doc(db, 'items', itemId), {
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

    const stats = await fetchStatsSnapshot(db);
    return { stats };
  },

  async updateSettings(payload: {
    settings?: Partial<BusinessSettings>;
    startingNumber?: number;
    confirmStartingNumberChange?: boolean;
  }): Promise<{ settings: BusinessSettings; sequence: SequenceState }> {
    const db = requireDb();

    let issuedNumbers: number[] = [];
    if (payload.startingNumber !== undefined) {
      const issuedSnap = await getDocs(collection(db, ISSUED_NUMBERS_COLLECTION));
      issuedNumbers = issuedSnap.docs.map((d) => Number(d.id) || 0);
    }

    return runTransaction(db, async (tx) => {
      const settingsRef = doc(db, APP_STATE_COLLECTION, SETTINGS_DOC_ID);
      const sequenceRef = doc(db, APP_STATE_COLLECTION, SEQUENCE_DOC_ID);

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
              ? normalizeStr(s.businessName) || 'Soham'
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
};
