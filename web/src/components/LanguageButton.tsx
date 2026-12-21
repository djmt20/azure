import { Button } from '@fluentui/react-components';
import { useLocation, useNavigate } from 'react-router-dom';
import { pathInLanguage, setLanguage, useI18n } from '../i18n';

/** Offers the other language, named in that language so its readers can find it. */
export function LanguageButton() {
  const { language } = useI18n();
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const other = language === 'en'
    ? { code: 'fr', name: 'Français', action: 'Français : passer en français' } as const
    : { code: 'en', name: 'English', action: 'English: switch to English' } as const;
  const change = () => {
    setLanguage(other.code);
    const path = pathInLanguage(pathname, other.code);
    if (path) navigate(path + search + hash, { replace: true });
  };
  return (
    <Button appearance="subtle" className="language-button" lang={other.code} aria-label={other.action} onClick={change}>
      <span className="language-name">{other.name}</span><span className="language-code">{other.code.toUpperCase()}</span>
    </Button>
  );
}
