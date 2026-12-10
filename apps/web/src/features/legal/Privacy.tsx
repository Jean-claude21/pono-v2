import * as m from '@/paraglide/messages.js';

/** Where people write to Pono (103): support, data requests, deletion. */
export const CONTACT_EMAIL = 'contact@kete.digital';

const SECTIONS = [
  [m.privacy_who_title, m.privacy_who_body],
  [m.privacy_collect_title, m.privacy_collect_body],
  [m.privacy_unseen_title, m.privacy_unseen_body],
  [m.privacy_where_title, m.privacy_where_body],
  [m.privacy_security_title, m.privacy_security_body],
  [m.privacy_cookies_title, m.privacy_cookies_body],
  [m.privacy_rights_title, m.privacy_rights_body],
] as const;

/** Pono's privacy page (103): only what the code and the production setup really do. */
export function Privacy() {
  return (
    <div className="home">
      <header className="home-header">
        <div className="wrap">
          <a className="monogram" href="/">
            <b>P</b>Pono
          </a>
        </div>
      </header>
      <main className="wrap legal">
        <h1>{m.privacy_title()}</h1>
        <p className="mute">{m.privacy_updated()}</p>
        <p className="legal-intro">{m.privacy_intro()}</p>
        {SECTIONS.map(([title, body]) => (
          <section key={title()}>
            <h2>{title()}</h2>
            <p>{body()}</p>
          </section>
        ))}
        <section>
          <h2>{m.privacy_contact_title()}</h2>
          <p>
            <a href={`mailto:${CONTACT_EMAIL}`}>{m.privacy_contact_email()}</a>
          </p>
        </section>
      </main>
    </div>
  );
}
