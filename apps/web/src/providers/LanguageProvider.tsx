import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type Language = 'pt-BR' | 'es' | 'en';

interface LanguageContextType {
    language: Language;
    setLanguage: (lang: Language) => void;
    getLanguageLabel: (lang: Language) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

const LANGUAGE_LABELS: Record<Language, string> = {
    'pt-BR': 'Português',
    'es': 'Español',
    'en': 'English'
};

const STORAGE_KEY = 'aira-language';

// Lookup puro num mapa de módulo: fora do componente a identidade é estável de
// graça e a função sai das deps do useMemo do value.
function getLanguageLabel(lang: Language): string {
    return LANGUAGE_LABELS[lang];
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
    const [language, setLanguageState] = useState<Language>(() => {
        const saved = localStorage.getItem(STORAGE_KEY);
        return (saved as Language) || 'pt-BR';
    });

    // Só usa o argumento e o setter do useState (estável): deps [] sem risco de
    // closure obsoleta — nenhum estado do componente é lido aqui.
    const setLanguage = useCallback((lang: Language) => {
        setLanguageState(lang);
        localStorage.setItem(STORAGE_KEY, lang);
        document.documentElement.lang = lang;
    }, []);

    useEffect(() => {
        document.documentElement.lang = language;
    }, [language]);

    // `language` é o único estado no value; `setLanguage` é useCallback([]) e
    // `getLanguageLabel` é função de módulo (constante).
    const value = useMemo(
        () => ({ language, setLanguage, getLanguageLabel }),
        [language, setLanguage],
    );

    return (
        <LanguageContext.Provider value={value}>
            {children}
        </LanguageContext.Provider>
    );
}

export function useLanguage() {
    const context = useContext(LanguageContext);
    if (context === undefined) {
        throw new Error('useLanguage must be used within a LanguageProvider');
    }
    return context;
}
