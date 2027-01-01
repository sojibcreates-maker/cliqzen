// Inline bilingual strings for v1.3 UI: L('English', 'বাংলা').
import { useContext } from 'react';
import { LangContext } from './i18n';
export function useL() {
  const lang = useContext(LangContext);
  return (en: string, bn: string) => (lang === 'bn' ? bn : en);
}
