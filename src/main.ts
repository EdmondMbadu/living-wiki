import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { configureQrLinks } from './app/qr-links';

configureQrLinks(async (url) => {
  const [{ httpsCallable }, { getFirebaseFunctions }] = await Promise.all([
    import('firebase/functions'), import('./app/firebase.client'),
  ]);
  const createLink = httpsCallable<{ url: string }, { url: string }>(
    getFirebaseFunctions(), 'createQrLink', { timeout: 5000 },
  );
  return (await createLink({ url })).data.url;
});

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
