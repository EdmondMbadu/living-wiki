import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../auth.service';
import { SignInComponent } from './sign-in';

describe('SignInComponent', () => {
  const signInWithEmail = jasmine.createSpy('signInWithEmail');
  const signInWithGoogle = jasmine.createSpy('signInWithGoogle');
  const navigate = jasmine.createSpy('navigate');
  const navigateByUrl = jasmine.createSpy('navigateByUrl');

  beforeEach(() => {
    signInWithEmail.calls.reset();
    signInWithGoogle.calls.reset();
    navigate.calls.reset();
    navigateByUrl.calls.reset();
    signInWithEmail.and.resolveTo({ needsEmailVerification: false });
    signInWithGoogle.and.resolveTo({ needsEmailVerification: false });
    navigate.and.resolveTo(true);
    navigateByUrl.and.resolveTo(true);

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap: convertToParamMap({ redirectTo: '/wikis' }) },
          },
        },
        {
          provide: AuthService,
          useValue: {
            signInWithEmail,
            signInWithGoogle,
            toFriendlyError: () => 'Friendly error',
          },
        },
        { provide: Router, useValue: { navigate, navigateByUrl } },
      ],
    });
  });

  it('normalizes email and returns to the intended destination', async () => {
    const component = TestBed.runInInjectionContext(() => new SignInComponent());
    component.form.setValue({
      email: '  ADA@EXAMPLE.COM  ',
      password: 'password123',
      rememberMe: true,
    });

    await component.signInWithEmail();

    expect(signInWithEmail).toHaveBeenCalledOnceWith({
      email: 'ada@example.com',
      password: 'password123',
      remember: true,
    });
    expect(navigateByUrl).toHaveBeenCalledOnceWith('/wikis');
  });

  it('routes unverified email users through verification without losing context', async () => {
    signInWithEmail.and.resolveTo({ needsEmailVerification: true });
    const component = TestBed.runInInjectionContext(() => new SignInComponent());
    component.form.setValue({
      email: 'Ada@Example.com',
      password: 'password123',
      rememberMe: false,
    });

    await component.signInWithEmail();

    expect(navigate).toHaveBeenCalledOnceWith(['/verify-email'], {
      queryParams: { redirectTo: '/wikis', email: 'ada@example.com' },
    });
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('prevents duplicate Google popup requests', async () => {
    let resolveGoogle!: (value: { needsEmailVerification: boolean }) => void;
    signInWithGoogle.and.returnValue(new Promise((resolve) => {
      resolveGoogle = resolve;
    }));
    const component = TestBed.runInInjectionContext(() => new SignInComponent());

    const firstAttempt = component.signInWithGoogle();
    const duplicateAttempt = component.signInWithGoogle();
    resolveGoogle({ needsEmailVerification: false });
    await Promise.all([firstAttempt, duplicateAttempt]);

    expect(signInWithGoogle).toHaveBeenCalledTimes(1);
    expect(navigateByUrl).toHaveBeenCalledOnceWith('/wikis');
  });
});

describe('Sign-in form', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: AuthService, useValue: { signInWithEmail: jasmine.createSpy() } },
      ],
    });
  });

  it('links validation messages to the empty fields before attempting sign-in', () => {
    const fixture = TestBed.createComponent(SignInComponent);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    page.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    fixture.detectChanges();

    expect(TestBed.inject(AuthService).signInWithEmail).not.toHaveBeenCalled();
    for (const name of ['email', 'password']) {
      const input = page.querySelector(`#sign-in-${name}`)!;
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(input.getAttribute('aria-describedby')).toBe(`${name}-error`);
      expect(page.querySelector(`#${name}-error`)?.textContent).toBeTruthy();
    }
  });

  it('reveals and masks the same password without submitting the form', () => {
    const fixture = TestBed.createComponent(SignInComponent);
    fixture.componentInstance.form.controls.password.setValue('example');
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    const input = page.querySelector<HTMLInputElement>('#sign-in-password')!;
    const toggle = page.querySelector<HTMLButtonElement>('button[aria-label="Show password"]')!;
    toggle.click();
    fixture.detectChanges();
    expect(input.type).toBe('text');
    expect(toggle.getAttribute('aria-label')).toBe('Hide password');
    toggle.click();
    fixture.detectChanges();
    expect(input.type).toBe('password');
    expect(input.value).toBe('example');
    expect(fixture.componentInstance.form.controls.email.untouched).toBeTrue();
  });
});
