import { isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { isBoardCreatorLink, privateMastermindId } from './boards/board-root-route';

export const authGuard: CanActivateFn = async (_route, state) => {
  const platformId = inject(PLATFORM_ID);
  if (!isPlatformBrowser(platformId)) {
    return true;
  }

  const authService = inject(AuthService);
  const router = inject(Router);

  await authService.waitForReady();

  if (authService.isAuthenticated() && authService.needsEmailVerification()) {
    await authService.refreshUser().catch(() => null);
  }

  if (!authService.isAuthenticated()) {
    return router.createUrlTree(['/sign-in'], { queryParams: { redirectTo: state.url } });
  }

  return authService.needsEmailVerification()
    ? router.createUrlTree(['/verify-email'], { queryParams: { redirectTo: state.url } })
    : true;
};

export const guestOnlyGuard: CanActivateFn = async (route) => {
  const platformId = inject(PLATFORM_ID);
  if (!isPlatformBrowser(platformId)) {
    return true;
  }

  const authService = inject(AuthService);
  const router = inject(Router);

  await authService.waitForReady();

  if (!authService.isAuthenticated()) {
    return true;
  }

  const requestedRedirect = route.queryParamMap.get('redirectTo');
  const redirectTo = isSafeInternalRedirect(requestedRedirect) ? requestedRedirect : '/home';

  return authService.needsEmailVerification()
    ? router.createUrlTree(['/verify-email'], { queryParams: { redirectTo } })
    : router.parseUrl(redirectTo);
};

function isSafeInternalRedirect(value: string | null): value is string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//');
}

export const boardsRootRedirectGuard: CanActivateFn = (route, state) => {
  const create = route.queryParamMap.get('create');
  if (create === 'mastermind' && privateMastermindId(route.queryParamMap.get('draft'))) {
    return authGuard(route, state);
  }
  const authService = inject(AuthService);
  if (!authService.isAuthenticated() || isBoardCreatorLink(create)) {
    return true;
  }

  const ownerHandle = authService.displayName()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return inject(Router).createUrlTree(['/boards/u', ownerHandle]);
};

export const adminGuard: CanActivateFn = async (_route, state) => {
  const platformId = inject(PLATFORM_ID);
  if (!isPlatformBrowser(platformId)) {
    return true;
  }

  const authService = inject(AuthService);
  const router = inject(Router);

  await authService.waitForReady();

  if (authService.isAuthenticated() && authService.needsEmailVerification()) {
    await authService.refreshUser().catch(() => null);
  }

  if (!authService.isAuthenticated()) {
    return router.createUrlTree(['/sign-in'], { queryParams: { redirectTo: state.url } });
  }

  if (authService.needsEmailVerification()) {
    return router.createUrlTree(['/verify-email'], { queryParams: { redirectTo: state.url } });
  }

  return authService.isAdmin() ? true : router.createUrlTree(['/home']);
};
