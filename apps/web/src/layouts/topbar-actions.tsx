import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

interface TopbarActionsContextValue {
  actions: ReactNode;
  setActions: (node: ReactNode) => void;
}

const TopbarActionsContext = createContext<TopbarActionsContextValue>({
  actions: null,
  setActions: () => {},
});

export function TopbarActionsProvider({ children }: { children: ReactNode }) {
  const [actions, setActions] = useState<ReactNode>(null);
  const value = useMemo(() => ({ actions, setActions }), [actions]);
  return (
    <TopbarActionsContext.Provider value={value}>
      {children}
    </TopbarActionsContext.Provider>
  );
}

export function useTopbarActions(): ReactNode {
  return useContext(TopbarActionsContext).actions;
}

// Page-scoped actions for the AppLayout mobile topbar. Pass null to clear.
// Auto-clears on unmount.
export function useSetTopbarActions(node: ReactNode | null): void {
  const { setActions } = useContext(TopbarActionsContext);
  useEffect(() => {
    setActions(node);
  }, [node, setActions]);
  useEffect(
    () => () => {
      setActions(null);
    },
    [setActions],
  );
}
