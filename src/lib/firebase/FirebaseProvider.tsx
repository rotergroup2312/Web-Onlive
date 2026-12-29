import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { useAuditStore } from '../audit/useAudit';
import { useCustomersStore } from '../../modules/customers/services/customersStore';
import { usePipelineStore } from '../../modules/crm-pipeline/services/pipelineStore';
import { useOrdersStore } from '../../modules/orders/services/ordersStore';
import { auth, googleProvider, testConnection } from './client';
import { hydrateWorkspaceFromCloud, resetSyncSnapshots } from './firestoreSync';

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  syncing: boolean;
  lastSyncedAt: string | null;
  signInWithGoogle: () => Promise<User>;
  signOutCloud: () => Promise<void>;
  triggerSync: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const hydratedUidRef = useRef<string | null>(null);

  const runHydration = useCallback(async (firebaseUser: User) => {
    if (!firebaseUser.emailVerified) return;
    setSyncing(true);
    try {
      await hydrateWorkspaceFromCloud(
        firebaseUser.uid,
        firebaseUser.displayName || firebaseUser.email || 'İstifadəçi',
        {
          setCustomers: (items) => useCustomersStore.getState().replaceAll(items),
          getLocalCustomers: () => useCustomersStore.getState().customers,
          setDeals: (items) => usePipelineStore.getState().replaceAll(items),
          getLocalDeals: () => usePipelineStore.getState().deals,
          setOrders: (items) => useOrdersStore.getState().replaceAll(items),
          getLocalOrders: () => useOrdersStore.getState().orders,
          setAuditLogs: (items) => useAuditStore.getState().replaceAll(items),
          getLocalAuditLogs: () => useAuditStore.getState().logs,
        }
      );
      setLastSyncedAt(new Date().toISOString());
    } catch (err) {
      console.error('Cloud sync failed:', err);
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    void testConnection();
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        hydratedUidRef.current = null;
        resetSyncSnapshots();
        return;
      }
      if (firebaseUser.emailVerified && hydratedUidRef.current !== firebaseUser.uid) {
        hydratedUidRef.current = firebaseUser.uid;
        void runHydration(firebaseUser);
      }
    });
    return () => unsubscribe();
  }, [runHydration]);

  const signInWithGoogle = useCallback(async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    return cred.user;
  }, []);

  const signOutCloud = useCallback(async () => {
    hydratedUidRef.current = null;
    resetSyncSnapshots();
    await signOut(auth);
    setLastSyncedAt(null);
  }, []);

  const triggerSync = useCallback(async () => {
    if (auth.currentUser && auth.currentUser.emailVerified) {
      await runHydration(auth.currentUser);
    }
  }, [runHydration]);

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        syncing,
        lastSyncedAt,
        signInWithGoogle,
        signOutCloud,
        triggerSync,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used inside FirebaseProvider');
  }
  return ctx;
}
