import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Amplify } from 'aws-amplify';
import { Authenticator } from '@aws-amplify/ui-react';
import '@aws-amplify/ui-react/styles.css';
import outputs from '../amplify_outputs.json';
import App from './App.tsx';
import { AuthGate } from './components/AuthShell';
import './index.css';

// Connects the website to the AWS backend created by `npx ampx sandbox`.
Amplify.configure(outputs);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Authenticator.Provider>
      <AuthGate app={<App />} />
    </Authenticator.Provider>
  </StrictMode>,
);
