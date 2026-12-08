import { createFileRoute } from '@tanstack/react-router';
import { SubNav } from '@/features/shell/SubNav';
import { Shell, useTheme } from '@/features/shell/Shell';
import { Card, PageHead } from '@/features/shell/ui';
import * as m from '@/paraglide/messages.js';
import { getLocale, setLocale } from '@/paraglide/runtime.js';
import { Segments } from '@/ui/kit';

export const Route = createFileRoute('/appearance')({
  component: () => (
    <Shell section="account">
      <SubNav group="account" current="appearance" />
      <Appearance />
    </Shell>
  ),
});

/** Appearance (088): the theme and the language, the same choices as the side bar, in one place. */
function Appearance() {
  const { theme, choose } = useTheme();
  return (
    <>
      <PageHead title={m.appearance_title()} intro={m.appearance_intro()} />
      <Card title={m.appearance_card()} icon="sun">
        <ul className="rules-list">
          <li className="rule-row">
            <div className="uses-text">
              <span className="uses-label">{m.appearance_theme()}</span>
              <span className="tiny mute">{m.appearance_theme_help()}</span>
            </div>
            <Segments
              label={m.appearance_theme()}
              value={theme}
              onChange={choose}
              items={[
                { value: 'light', label: m.appearance_light() },
                { value: 'dark', label: m.appearance_dark() },
                { value: 'system', label: m.appearance_system() },
              ]}
            />
          </li>
          <li className="rule-row">
            <div className="uses-text">
              <span className="uses-label">{m.appearance_language()}</span>
              <span className="tiny mute">{m.appearance_language_help()}</span>
            </div>
            <Segments
              label={m.appearance_language()}
              value={getLocale()}
              onChange={(l) => void setLocale(l)}
              items={[
                { value: 'fr', label: m.appearance_french() },
                { value: 'en', label: m.appearance_english() },
              ]}
            />
          </li>
        </ul>
      </Card>
    </>
  );
}
