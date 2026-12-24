/**
 * What ExFin is and how it looks: its promises, name, logo and colours. Also open before ExFin is set up.
 * @module
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { BOOK_SIZE } from '../lib/colours';
import { Card, Logo, Page } from '../ui/common';
import { network } from '../data/network';
import { useStore } from '../data/store';
import { whoAmI } from '../sync/api';
import { logoNow, onLook } from '../ui/look';

/** The public page, which shows ExFin to people who don't have it yet. Its files are in a repository of their own. */
const TOUR = 'https://exfinapp.pages.dev/';

/**
 * Where ExFin's code is. The address stays the same when the repository becomes public, so nothing has to change here.
 * Until then GitHub shows its "not found" page to everybody else, which the card explains.
 */
const CODE = 'https://github.com/jomkuriakose/exfin';

/** The About page. */
export function AboutPage() {
  const { ready } = useStore(),
    logo = useSyncExternalStore(onLook, logoNow),
    [coffee, setCoffee] = useState<string>();
  useEffect(() => {
    if (network() !== 'offline')
      void whoAmI().then(
        me => setCoffee(me.coffee),
        () => {},
      );
  }, []);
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
      <Card title="Show ExFin to others">
        <p>
          The public page shows what ExFin does, with pictures. Visitors can split a bill, try on the designs and see
          encryption at work. Good to send to a friend.
        </p>
        <div className="row wrap">
          <a className="button" href={TOUR} target="_blank" rel="noopener noreferrer">
            Open the public page
          </a>
        </div>
      </Card>
      <Card title="Source code">
        <p>
          ExFin’s code is on GitHub. Once it is open to everyone, you can read there how your data is protected, report
          a fault, or run your own copy. If GitHub says that the page was not found, it isn’t open yet.
        </p>
        <div className="row wrap">
          <a className="button" href={CODE} target="_blank" rel="noopener noreferrer">
            Code on GitHub
          </a>
        </div>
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
      {coffee && (
        <Card title="Support ExFin">
          <p>
            ExFin is free, and everything in it stays free. If it helps you, you can buy its maker a coffee. That opens
            another website, which takes the payment. ExFin doesn’t learn whether you did, and sends nothing about you.
          </p>
          <div className="row wrap">
            <a
              className="button"
              href={`https://buymeacoffee.com/${encodeURIComponent(coffee)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Buy me a coffee
            </a>
          </div>
        </Card>
      )}
      <Card title="Licence">
        <p>
          ExFin has the MIT licence: anyone who has its code may use, change and share it, also in something they sell,
          as long as the licence stays with it. It comes without any guarantee.
        </p>
        <div className="row wrap">
          <a className="button" href="./licences.txt" download="exfin-licences.txt">
            ExFin’s licence, and those of its parts
          </a>
        </div>
      </Card>
    </Page>
  );
}
