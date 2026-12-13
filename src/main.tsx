import { createRoot } from 'react-dom/client';
import App from './App';
import { finishSignIn } from './lib/drive';
import { Crash } from './ui/Crash';
import './styles.css';

// Google returns to this page with the access token in the address. Take it out before anything renders.
const back = /[#&](access_token|error)=/.test(location.hash) ? location.hash : '';
if (back) history.replaceState(null, '', `${location.pathname}#/backup`);
const root = createRoot(document.getElementById('root')!);
(back ? finishSignIn(back) : Promise.resolve(null)).then(
  r =>
    root.render(
      <Crash>
        <App signIn={r} />
      </Crash>,
    ),
  () => {
    root.render(
      <p className="fatal">ExFin could not open its storage. Private browsing can block it, so try a normal window.</p>,
    );
  },
);
