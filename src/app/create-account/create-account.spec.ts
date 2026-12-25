import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../auth.service';
import { CreateAccountComponent } from './create-account';

describe('CreateAccountComponent', () => {
  const createAccount = jasmine.createSpy('createAccount');
  const signInWithGoogle = jasmine.createSpy('signInWithGoogle');
  const navigate = jasmine.createSpy('navigate');
  const navigateByUrl = jasmine.createSpy('navigateByUrl');

  beforeEach(() => {
    createAccount.calls.reset();
    signInWithGoogle.calls.reset();
    navigate.calls.reset();
    navigateByUrl.calls.reset();
    createAccount.and.resolveTo({ needsEmailVerification: true, verificationEmailSent: true });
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
            createAccount,
            signInWithGoogle,
            toFriendlyError: () => 'Friendly error',
          },
        },
        { provide: Router, useValue: { navigate, navigateByUrl } },
      ],
    });
  });

  it('normalizes identity fields and preserves the intended destination', async () => {
    const component = TestBed.runInInjectionContext(() => new CreateAccountComponent());
    component.form.setValue({
      fullName: '  Ada   Lovelace  ',
      email: '  ADA@EXAMPLE.COM  ',
      password: 'password123',
      confirmPassword: 'password123',
      agreeToTerms: true,
      rememberMe: true,
    });

    await component.createAccount();

    expect(createAccount).toHaveBeenCalledOnceWith({
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'password123',
      remember: true,
      redirectTo: '/wikis',
    });
    expect(navigate).toHaveBeenCalledOnceWith(['/verify-email'], {
      queryParams: { redirectTo: '/wikis', sent: '1' },
    });
  });

  it('does not submit a whitespace-only name', async () => {
    const component = TestBed.runInInjectionContext(() => new CreateAccountComponent());
    component.form.setValue({
      fullName: '   ',
      email: 'ada@example.com',
      password: 'password123',
      confirmPassword: 'password123',
      agreeToTerms: true,
      rememberMe: true,
    });

    await component.createAccount();

    expect(createAccount).not.toHaveBeenCalled();
    expect(component.form.controls.fullName.invalid).toBeTrue();
  });

  it('prevents duplicate Google popup requests and returns to the requested page', async () => {
    let resolveGoogle!: (value: { needsEmailVerification: boolean }) => void;
    signInWithGoogle.and.returnValue(new Promise((resolve) => {
      resolveGoogle = resolve;
    }));
    const component = TestBed.runInInjectionContext(() => new CreateAccountComponent());

    const firstAttempt = component.continueWithGoogle();
    const duplicateAttempt = component.continueWithGoogle();
    resolveGoogle({ needsEmailVerification: false });
    await Promise.all([firstAttempt, duplicateAttempt]);

    expect(signInWithGoogle).toHaveBeenCalledTimes(1);
    expect(navigateByUrl).toHaveBeenCalledOnceWith('/wikis');
  });
});

describe('Create-account form', () => {
  const createAccount = jasmine.createSpy('createAccount');
  const signInWithGoogle = jasmine.createSpy('signInWithGoogle');

  beforeEach(() => {
    createAccount.calls.reset();
    signInWithGoogle.calls.reset();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: AuthService, useValue: { createAccount, signInWithGoogle } },
      ],
    });
  });

  it('distinguishes an empty confirmation from a mismatch and requires consent', () => {
    const fixture = TestBed.createComponent(CreateAccountComponent);
    const page: HTMLElement = fixture.nativeElement;
    const form = fixture.componentInstance.form;
    form.patchValue({ fullName: 'Ada Lovelace', email: 'ada@example.com', password: 'test-password' });
    fixture.detectChanges();
    const submit = page.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    submit.click();
    fixture.detectChanges();

    const confirm = page.querySelector<HTMLInputElement>('#create-confirm-password')!;
    expect(confirm.getAttribute('aria-describedby')).toBe('confirm-error');
    expect(page.querySelector('#confirm-error')?.textContent).toContain('Confirm your password.');
    form.controls.confirmPassword.setValue('different');
    fixture.detectChanges();
    expect(page.querySelector('#confirm-error')?.textContent).toContain('Passwords do not match.');

    form.controls.confirmPassword.setValue('test-password');
    submit.click();
    fixture.detectChanges();
    expect(confirm.getAttribute('aria-invalid')).toBe('false');
    expect(page.querySelector('#confirm-error')).toBeNull();
    expect(page.querySelector('#terms-error')).not.toBeNull();
    expect(createAccount).not.toHaveBeenCalled();
  });

  it('reveals only the selected password without submitting', () => {
    const fixture = TestBed.createComponent(CreateAccountComponent);
    const page: HTMLElement = fixture.nativeElement;
    fixture.detectChanges();
    const password = page.querySelector<HTMLInputElement>('#create-password')!;
    const confirmation = page.querySelector<HTMLInputElement>('#create-confirm-password')!;
    const toggle = page.querySelector<HTMLButtonElement>('button[aria-controls="create-confirm-password"]')!;
    toggle.click();
    fixture.detectChanges();
    expect(confirmation.type).toBe('text');
    expect(password.type).toBe('password');
    toggle.click();
    fixture.detectChanges();
    expect(confirmation.type).toBe('password');
    expect(fixture.componentInstance.form.untouched).toBeTrue();
  });

  it('keeps both actions disabled while Google sign-up is pending', async () => {
    const fixture = TestBed.createComponent(CreateAccountComponent);
    const page: HTMLElement = fixture.nativeElement;
    const signup = spyOn(fixture.componentInstance, 'continueWithGoogle').and.callThrough();
    spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    signInWithGoogle.and.resolveTo({ needsEmailVerification: false });
    fixture.detectChanges();
    const google = page.querySelector<HTMLButtonElement>('.google-button')!;
    google.click();
    fixture.detectChanges();
    expect(google.disabled).toBeTrue();
    expect(page.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBeTrue();
    expect(signInWithGoogle).toHaveBeenCalledOnceWith(true);
    await signup.calls.mostRecent().returnValue;
    fixture.detectChanges();
    expect(google.disabled).toBeFalse();
    expect(page.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBeFalse();
  });
});
