import { createRoot } from 'react-dom/client';
import { Root } from './Root';
import { Crash } from './ui/Crash';
import './styles.css';
import './designs.css';
import { wearLast } from './ui/look';
import { followPresses } from './ui/moves';

wearLast();
followPresses(); // before React listens for a new address

// Google returns to this page with a token or a one-time code in the address. Take it out before anything renders.
const back = /[#&](access_token|drive_code|error)=/.test(location.hash) ? location.hash : '';
if (back) history.replaceState(null, '', `${location.pathname}#/backup`);
// The mark for the offline worker that the server puts there (vite.config.ts). It has done its work.
else if (location.search) history.replaceState(null, '', location.pathname + location.hash);
createRoot(document.getElementById('root')!).render(
  <Crash>
    <Root back={back} />
  </Crash>,
);
