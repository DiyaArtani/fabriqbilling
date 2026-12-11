import React, { createContext, useCallback, useContext, useState } from 'react';
import type { RegisteredBusiness, UserSession } from '../types/challan';
import { api } from '../services/api';

interface BusinessContextValue {
  business: RegisteredBusiness | null;
  businessId: string | null;
  businessLoading: boolean;
  businessError: string;
  needsBusinessSetup: boolean;
  resolveBusinessForUser: (session: UserSession) => Promise<RegisteredBusiness | null>;
  createBusinessForCurrentUser: (
    session: UserSession,
    details: {
      businessName: string;
      address?: string;
      proprietorName?: string;
      contactNumber?: string;
      tagline?: string;
      signatoryTitle?: string;
      logoDataUrl?: string | null;
      startingNumber?: number;
      defaultItemRows?: number;
    }
  ) => Promise<RegisteredBusiness>;
  setActiveBusiness: (biz: RegisteredBusiness | null) => void;
  clearBusiness: () => void;
}

const BusinessContext = createContext<BusinessContextValue | null>(null);

export const BusinessProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [business, setBusiness] = useState<RegisteredBusiness | null>(null);
  const [businessLoading, setBusinessLoading] = useState(false);
  const [businessError, setBusinessError] = useState('');
  const [needsBusinessSetup, setNeedsBusinessSetup] = useState(false);

  const resolveBusinessForUser = useCallback(async (session: UserSession) => {
    if (!session.uid) {
      setBusiness(null);
      setNeedsBusinessSetup(false);
      return null;
    }

    setBusinessLoading(true);
    setBusinessError('');
    try {
      const existing = await api.getBusinessByOwnerId(session.uid);
      if (existing) {
        setBusiness(existing);
        setNeedsBusinessSetup(false);
        return existing;
      }
      setBusiness(null);
      setNeedsBusinessSetup(true);
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load business profile.';
      setBusinessError(msg);
      return null;
    } finally {
      setBusinessLoading(false);
    }
  }, []);

  const createBusinessForCurrentUser = useCallback(
    async (
      session: UserSession,
      details: {
        businessName: string;
        address?: string;
        proprietorName?: string;
        contactNumber?: string;
        tagline?: string;
        signatoryTitle?: string;
        logoDataUrl?: string | null;
        startingNumber?: number;
        defaultItemRows?: number;
      }
    ) => {
      if (!session.uid) {
        throw new Error('Authenticated user ID is missing.');
      }
      setBusinessLoading(true);
      setBusinessError('');
      try {
        const created = await api.createBusinessForOwner({
          ownerId: session.uid,
          ownerEmail: session.email,
          ownerName: session.displayName,
          businessName: details.businessName,
          address: details.address,
          proprietorName: details.proprietorName,
          contactNumber: details.contactNumber,
          tagline: details.tagline,
          signatoryTitle: details.signatoryTitle,
          logoDataUrl: details.logoDataUrl,
          startingNumber: details.startingNumber,
          defaultItemRows: details.defaultItemRows,
        });
        setBusiness(created);
        setNeedsBusinessSetup(false);
        return created;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to create business.';
        setBusinessError(msg);
        throw err;
      } finally {
        setBusinessLoading(false);
      }
    },
    []
  );

  const setActiveBusiness = useCallback((biz: RegisteredBusiness | null) => {
    setBusiness(biz);
    setNeedsBusinessSetup(false);
    setBusinessError('');
  }, []);

  const clearBusiness = useCallback(() => {
    setBusiness(null);
    setBusinessLoading(false);
    setBusinessError('');
    setNeedsBusinessSetup(false);
  }, []);

  return (
    <BusinessContext.Provider
      value={{
        business,
        businessId: business?.id ?? null,
        businessLoading,
        businessError,
        needsBusinessSetup,
        resolveBusinessForUser,
        createBusinessForCurrentUser,
        setActiveBusiness,
        clearBusiness,
      }}
    >
      {children}
    </BusinessContext.Provider>
  );
};

export function useBusiness(): BusinessContextValue {
  const ctx = useContext(BusinessContext);
  if (!ctx) {
    throw new Error('useBusiness must be used within a BusinessProvider.');
  }
  return ctx;
}
