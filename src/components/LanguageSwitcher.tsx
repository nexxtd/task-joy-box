import React from 'react';
import { LANGUAGES } from '@/i18n/translations';
import { useLanguage } from '@/context/LanguageContext';
import { CustomSelect } from '@/components/shared/CustomPickers';

interface Props {
  className?: string;
  compact?: boolean;
}

const LanguageSwitcher: React.FC<Props> = ({ className = '', compact }) => {
  const { lang, setLanguage, t } = useLanguage();

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      {!compact && <span className="text-xs text-muted-foreground">{t('Language')}</span>}
      <CustomSelect
        ariaLabel={t('Language')}
        size="sm"
        value={lang}
        onChange={setLanguage}
        options={LANGUAGES.map(l => ({ value: l.code, label: l.native }))}
      />
    </div>
  );
};

export default LanguageSwitcher;
