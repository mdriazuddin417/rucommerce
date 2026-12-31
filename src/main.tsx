import {createRoot} from 'react-dom/client';
import './index.css';

const root = createRoot(document.getElementById('root')!);
if (location.pathname === '/confirm') {
  void import('./components/CustomerConfirmation').then(({CustomerConfirmation}) => root.render(<CustomerConfirmation />));
} else {
  void import('./App').then(({default: App}) => root.render(<App />));
}
