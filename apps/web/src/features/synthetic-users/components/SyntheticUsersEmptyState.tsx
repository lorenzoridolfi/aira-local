/**
 * SyntheticUsersEmptyState.tsx
 * Shown when no cards match the active filters.
 */

import { TrendingUp } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { useNavigate } from 'react-router';

interface SyntheticUsersEmptyStateProps {
    hasFilters: boolean;
    onClearFilters?: () => void;
    isConfigured?: boolean;
    onOpenSettings?: (tab?: string) => void;
    onRunRadar?: () => void;
}

export function SyntheticUsersEmptyState({
    hasFilters,
    onClearFilters,
    isConfigured,
    onOpenSettings,
    onRunRadar,
}: SyntheticUsersEmptyStateProps) {
    const navigate = useNavigate();
    return (
        <div className="flex flex-col items-center justify-center py-24 text-center gap-4">
            <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center">
                <TrendingUp className="w-8 h-8 text-primary" />
            </div>
            <div>
                <p className="text-base font-medium text-foreground mb-1">
                    {hasFilters
                        ? "Nenhum resultado encontrado"
                        : "Nenhum usuário gerado ainda"}
                </p>
                <p className="text-sm text-muted-foreground max-w-xs mx-auto">
                    {hasFilters
                        ? "Tente ajustar ou limpar os filtros para ver mais resultados."
                        : "Crie agora as personas para sua próxima pesquisa"}
                </p>
            </div>
            {hasFilters && onClearFilters && (
                <Button variant="outline" size="sm" onClick={onClearFilters}>
                    Limpar filtros
                </Button>
            )}
            {!hasFilters && onOpenSettings && (
                <Button size="sm" onClick={() => navigate("/personas/briefing", { state: { startAt: "briefing" } })}>
                    Criar personas
                </Button>
            )}
        </div>
    );
}
