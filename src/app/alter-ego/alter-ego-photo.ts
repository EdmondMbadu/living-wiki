import {
  Component,
  ElementRef,
  OnDestroy,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';

@Component({
  selector: 'app-alter-ego-photo',
  standalone: true,
  template: `
    <section class="photo-step" aria-labelledby="ego-photo-title">
      <div class="photo-heading">
        <h2 id="ego-photo-title">Your portrait photo <span>(required)</span></h2>
        <p>Put yourself in the story. Take a clear picture with just your face in view.</p>
      </div>
      <input
        #upload
        hidden
        type="file"
        accept="image/jpeg,image/png,image/webp"
        [disabled]="disabled()"
        (change)="chooseFile($event)"
      />
      <input
        #nativeCamera
        hidden
        type="file"
        accept="image/*"
        capture="user"
        [disabled]="disabled()"
        (change)="chooseFile($event)"
      />
      @if (cameraOpen()) {
        <div class="camera-preview" [attr.aria-busy]="starting()">
          <video
            #video
            autoplay
            muted
            playsinline
            (loadeddata)="ready.set(true)"
            aria-label="Live camera preview"
          ></video>
          <p role="status">
            {{
              starting()
                ? 'Opening camera… Allow camera access when prompted.'
                : ready()
                  ? 'Center your face, then take your picture.'
                  : 'Preparing camera preview…'
            }}
          </p>
        </div>
        <div class="camera-controls">
          <button
            class="photo-primary"
            type="button"
            (click)="capture()"
            [disabled]="disabled() || !ready() || capturing()"
          >
            {{ capturing() ? 'Preparing picture…' : 'Take picture' }}
          </button>
          <button class="photo-secondary" type="button" (click)="stopCamera()">
            Cancel camera
          </button>
        </div>
      } @else {
        @if (photo()) {
          <div class="selected-photo">
            <img [src]="photo()" alt="Your selected portrait" />
            <div>
              <strong>Picture ready</strong>
              <p>You can retake it or choose another before you begin.</p>
              <button
                class="photo-remove"
                type="button"
                [disabled]="disabled()"
                (click)="removed.emit()"
              >
                Remove picture
              </button>
            </div>
          </div>
        }
        <button
          class="photo-primary photo-camera"
          type="button"
          [disabled]="disabled()"
          (click)="openCamera(nativeCamera)"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            aria-hidden="true"
          >
            <path
              d="M8 5 9.5 3h5L16 5h4a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z"
            />
            <circle cx="12" cy="12" r="4" />
          </svg>
          <span
            ><strong>{{ photo() ? 'Retake picture' : 'Take a picture' }}</strong
            ><small>Use your camera</small></span
          >
        </button>
      }
      <div class="photo-alternative"><span>or</span></div>
      <button
        class="photo-secondary photo-upload"
        type="button"
        [disabled]="disabled() || capturing()"
        (click)="stopCamera(); upload.click()"
      >
        Upload a picture
      </button>
      <p class="photo-formats">Choose an existing JPEG, PNG or WebP · under 4 MB</p>
      @if (error()) {
        <p class="photo-error" role="alert">{{ error() }}</p>
      }
    </section>
  `,
  styleUrl: './alter-ego-photo.css',
})
export class AlterEgoPhoto implements OnDestroy {
  readonly disabled = input(false);
  readonly photo = input('');
  readonly selected = output<File>();
  readonly removed = output<void>();
  readonly cameraOpen = signal(false);
  readonly starting = signal(false);
  readonly ready = signal(false);
  readonly capturing = signal(false);
  readonly error = signal('');
  private readonly stream = signal<MediaStream | null>(null);
  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');
  private request = 0;
  private destroyed = false;

  constructor() {
    effect(() => {
      const video = this.video()?.nativeElement;
      const stream = this.stream();
      if (!video || !stream) return;
      video.srcObject = stream;
      void video.play().catch(() => {
        if (this.stream() !== stream) return;
        this.stopCamera();
        this.error.set('The camera preview could not start. Please try again or upload a picture.');
      });
    });
    effect(() => {
      if (this.disabled()) this.stopCamera();
    });
  }

  async openCamera(fallback: HTMLInputElement) {
    if (this.disabled() || this.cameraOpen() || this.destroyed) return;
    this.error.set('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      fallback.click();
      return;
    }
    const request = ++this.request;
    this.cameraOpen.set(true);
    this.starting.set(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1200 }, height: { ideal: 1600 } },
        audio: false,
      });
      if (request !== this.request || this.destroyed) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.stream.set(stream);
      this.starting.set(false);
    } catch (e) {
      if (request !== this.request || this.destroyed) return;
      this.stopCamera();
      const denied = (e as { name?: string })?.name === 'NotAllowedError';
      this.error.set(
        denied
          ? 'Camera access was not allowed. Enable camera access in your browser to try again, or upload a picture below.'
          : 'Your camera is unavailable. Try again or upload a picture below.',
      );
    }
  }

  async capture() {
    const video = this.video()?.nativeElement;
    if (
      this.disabled() ||
      !this.ready() ||
      this.capturing() ||
      !video?.videoWidth ||
      !video.videoHeight
    )
      return;
    const request = this.request;
    this.capturing.set(true);
    try {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable');
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.9),
      );
      if (request !== this.request || this.destroyed) return;
      if (!blob) throw new Error('Capture unavailable');
      this.selected.emit(new File([blob], 'my-portrait.jpg', { type: 'image/jpeg' }));
      this.stopCamera();
    } catch {
      if (request === this.request && !this.destroyed)
        this.error.set('Your picture could not be captured. Please try again or upload a picture.');
    } finally {
      if (request === this.request) this.capturing.set(false);
    }
  }

  chooseFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.disabled() || this.destroyed) return;
    this.stopCamera();
    this.error.set('');
    this.selected.emit(file);
  }

  stopCamera() {
    ++this.request;
    this.stream()
      ?.getTracks()
      .forEach((track) => track.stop());
    const video = this.video()?.nativeElement;
    if (video) video.srcObject = null;
    this.stream.set(null);
    this.cameraOpen.set(false);
    this.starting.set(false);
    this.ready.set(false);
    this.capturing.set(false);
  }

  ngOnDestroy() {
    this.destroyed = true;
    this.stopCamera();
  }
}
