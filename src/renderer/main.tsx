import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App';
import { Hud } from './views/Hud';
import { DrawOverlay, Teleprompter, CamPreview } from './views/Aux';
import { installRangeFill } from './ui';
import { RegionPicker } from './views/Shot';
import { loadInstalledFonts } from './editor/Panels13';
import { FloatingBar, RegionRecPicker } from './views/Bar';

// bundled fonts must be ready before canvases draw captions / title cards with them
for (const f of ['600 16px "Inter"', '600 16px "Noto Sans Bengali"', '600 16px "JetBrains Mono"']) document.fonts?.load(f, f.includes('Bengali') ? 'অআ' : 'Aa').catch(() => {});
installRangeFill();
// Google Fonts downloaded earlier (v1.3) — available offline for captions / templates
if (!['#region', '#hud', '#bar', '#regionrec'].includes(location.hash)) loadInstalledFonts().catch(() => {});

const root = createRoot(document.getElementById('root')!);
const h = location.hash;
if (h === '#hud') { document.body.classList.add('hud-body'); root.render(<Hud />); }
else if (h === '#draw') { document.body.classList.add('hud-body'); root.render(<DrawOverlay />); }
else if (h === '#prompter') root.render(<Teleprompter />);
else if (h === '#campreview') { document.body.classList.add('hud-body'); root.render(<CamPreview />); }
else if (h === '#region') { document.body.classList.add('hud-body'); root.render(<RegionPicker />); }
else if (h === '#bar') { document.body.classList.add('hud-body'); root.render(<FloatingBar />); }
else if (h === '#regionrec') { document.body.classList.add('hud-body'); root.render(<RegionRecPicker />); }
else root.render(<App />);
