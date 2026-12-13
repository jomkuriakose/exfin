import { createRoot } from 'react-dom/client';
import { Root } from './Root';
import { Crash } from './ui/Crash';
import './styles.css';

// Google returns to this page with the access token in the address. Take it out before anything renders.
const back = /[#&](access_token|error)=/.test(location.hash) ? location.hash : '';
if (back) history.replaceState(null, '', `${location.pathname}#/backup`);
createRoot(document.getElementById('root')!).render(
  <Crash>
    <Root back={back} />
  </Crash>,
);
