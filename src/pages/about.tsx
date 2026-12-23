/**
 * What ExFin is and how it looks: its promises, name, logo and colours. Also open before ExFin is set up.
 * @module
 */
import { useSyncExternalStore } from 'react';
import { BOOK_SIZE } from '../lib/colours';
import { Card, Logo, Page } from '../ui/common';
import { useStore } from '../data/store';
import { logoNow, onLook } from '../ui/look';

/** The About page. */
export function AboutPage() {
  const { ready } = useStore(),
    logo = useSyncExternalStore(onLook, logoNow);
  return (
    <Page title="About ExFin">
      <section className="card hero-card about">
        <Logo size={96} label="The ExFin logo: a coin with one slice taken out" />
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
          The coin is your money, and the slice is the part you share or put aside. In the app it takes the colours you
          chose, and in dark the coin and the slice change places. The icon on a home screen stays green, because phones
          keep the one they got when ExFin was installed.
        </p>
        <div className="row wrap">
          <a className="button" href={logo} download="exfin-logo.svg">
            Logo in your colours, as SVG
          </a>
          <a className="button" href="./icon-512.png" download="exfin-logo.png">
            Original logo, as PNG
          </a>
        </div>
      </Card>
      <Card title="Colours">
        <p>
          The colours come from A Dictionary of Color Combinations by the Japanese artist Sanzo Wada, made in 1933 and
          1934. You can use any of its {BOOK_SIZE} combinations of two, three or four colours.
        </p>
        {ready && (
          <div className="row wrap">
            <a className="button" href="#/look">
              Design and colours
            </a>
          </div>
        )}
        <small>
          Colour values: the data set dictionary-of-colour-combinations by Matt DesLauriers (MIT), based on work by Dain
          M. Blodorn Kim.
        </small>
      </Card>
    </Page>
  );
}
