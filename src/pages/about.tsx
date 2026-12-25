/**
 * What ExFin is and how it looks: its promises, name, logo and colours. Also open before ExFin is set up.
 * @module
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { BOOK_SIZE } from '../lib/colours';
import { coffeePage, TOUR } from '../lib/links';
import { Card, Logo, Page } from '../ui/common';
import { network } from '../data/network';
import { useStore } from '../data/store';
import { whoAmI } from '../sync/api';
import { logoNow, onLook } from '../ui/look';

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
          <p>Accounts, budgets, shared bills and plans. ExFin is short for expenses and finance.</p>
        </div>
      </section>
      <Card title="What ExFin promises">
        <ul className="plain">
          <li>Only you can read your data. It is encrypted before it leaves your device.</li>
          <li>It works without internet. Your accounts and transactions are on your device.</li>
          <li>You can leave at any time, and take every transaction with you as a spreadsheet file.</li>
          <li>No advertising and no tracking.</li>
        </ul>
      </Card>
      <Card title="Show ExFin to others">
        <p>A page with pictures to send to a friend. They can split a bill and try the designs there.</p>
        <div className="row wrap">
          <a className="button" href={TOUR} target="_blank" rel="noopener noreferrer">
            Open the public page
          </a>
        </div>
      </Card>
      <Card title="Source code">
        <p>The code is open to everyone: see how your data is protected, report a fault, or run your own copy.</p>
        <div className="row wrap">
          <a className="button" href={CODE} target="_blank" rel="noopener noreferrer">
            Code on GitHub
          </a>
        </div>
      </Card>
      <Card
        title="Logo"
        more={
          <p>
            In the app the logo takes the colours you chose. The icon on your home screen stays green, because phones
            keep the one from when ExFin was installed.
          </p>
        }
      >
        <p>The coin is your money. The slice is the part you share or put aside.</p>
        <div className="row wrap">
          <a className="button" href={logo} download="exfin-logo.svg">
            Logo in your colours, as SVG
          </a>
          <a className="button" href="./icon-512.png" download="exfin-logo.png">
            Original logo, as PNG
          </a>
        </div>
      </Card>
      <Card
        title="Colours"
        more={
          <p>
            Colour values: the data set dictionary-of-colour-combinations by Matt DesLauriers (MIT), based on work by
            Dain M. Blodorn Kim.
          </p>
        }
      >
        <p>
          Choose from {BOOK_SIZE} combinations in A Dictionary of Color Combinations, by the Japanese artist Sanzo Wada
          (1933).
        </p>
        {ready && (
          <div className="row wrap">
            <a className="button" href="#/look">
              Design and colours
            </a>
          </div>
        )}
      </Card>
      {coffee && (
        <Card title="Support ExFin">
          <p>
            ExFin is free and stays free. If it helps you, buy its maker a coffee. This opens another website; ExFin
            sends nothing about you.
          </p>
          <div className="row wrap">
            <a className="button" href={coffeePage(coffee)} target="_blank" rel="noopener noreferrer">
              Buy me a coffee
            </a>
          </div>
        </Card>
      )}
      <Card title="Licence">
        <p>
          MIT licence: anyone may use, change, share and sell the code, as long as the licence stays with it. There is
          no guarantee.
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
