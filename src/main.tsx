import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {BusinessProvider} from './context/BusinessContext.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <BusinessProvider>
    <App />
  </BusinessProvider>
);
