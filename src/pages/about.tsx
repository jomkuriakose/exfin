/**
 * What ExFin is and how it looks: its promises, name, logo and colours. Also open before ExFin is set up.
 * @module
 */
import { COLOURS } from '../lib/colours';
import { Card, Page } from '../ui/common';

/** The About page. */
export function AboutPage() {
  return (
    <Page title="About ExFin">
      <section className="card hero-card about">
        <img src="./icon.svg" alt="The ExFin logo: a coin with one slice taken out" width="96" height="96" />
        <div>
          <p className="hero">Your money, in one private place.</p>
          <p>ExFin is short for expenses and finance. It keeps your accounts, budgets, shared bills and plans.</p>
        </div>
      </section>
      <Card title="What ExFin promises">
        <ul className="plain">
          <li>Only you can read your data. It is encrypted before it leaves your device.</li>
          <li>It works without internet. Your accounts and transactions are on your device.</li>
          <li>You can leave at any time. Every transaction can be saved to a file that spreadsheets open.</li>
          <li>No advertising, and nobody follows what you do in the app.</li>
        </ul>
      </Card>
      <Card title="Logo">
        <p>
          The coin is your money, and the slice is the part you share or put aside. Leave space around it, and don’t
          change its shape or colours.
        </p>
        <div className="row wrap">
          <a className="button" href="./icon.svg" download="exfin-logo.svg">
            Logo as SVG
          </a>
          <a className="button" href="./icon-512.png" download="exfin-logo.png">
            Logo as PNG
          </a>
        </div>
      </Card>
      <Card title="Colours">
        <p>
          Each set is a combination from A Dictionary of Color Combinations by the Japanese artist Sanzo Wada. Choose
          yours in Settings.
        </p>
        <ul className="swatches">
          {Object.values(COLOURS).map(c => (
            <li key={c.label}>
              <span className="swatch" aria-hidden="true">
                <i style={{ background: c.main.hex }} />
                <i style={{ background: c.beside.hex }} />
              </span>
              <span>
                <b>{c.label}</b>
                <small>
                  {c.main.name} {c.main.hex}, {c.beside.name} {c.beside.hex}. Combination {c.number}.
                </small>
              </span>
            </li>
          ))}
        </ul>
        <small>
          Colour values: the sanzo-wada data set by Dain M. Blodorn Kim, extended by Matt DesLauriers (MIT).
        </small>
      </Card>
    </Page>
  );
}
