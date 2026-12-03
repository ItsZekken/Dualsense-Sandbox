export interface KeyboardTrackerOptions {
  preventDefaultCodes?: readonly string[];
  onKeyDown?: (event: KeyboardEvent, isFirstPress: boolean) => void;
  onBlur?: () => void;
}

const DEFAULT_PREVENT_CODES = [
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
] as const;

/**
 * Shared keyboard state tracker with edge-triggered `justPressed` latching and
 * automatic focus-loss / visibility-change clearing to prevent stuck keys.
 */
export class KeyboardTracker {
  private held = new Set<string>();
  private latched = new Set<string>();
  private preventSet: Set<string>;
  private onKeyDownHook?: (event: KeyboardEvent, isFirstPress: boolean) => void;
  private onBlurHook?: () => void;
  private attached = false;

  private boundKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }

    if (this.preventSet.has(e.code)) {
      e.preventDefault();
    }

    const isFirstPress = !this.held.has(e.code) && !e.repeat;
    this.held.add(e.code);
    if (isFirstPress) {
      this.latched.add(e.code);
    }

    this.onKeyDownHook?.(e, isFirstPress);
  };

  private boundKeyUp = (e: KeyboardEvent) => {
    this.held.delete(e.code);
  };

  private boundBlur = () => {
    this.clear();
    this.onBlurHook?.();
  };

  private boundVisibility = () => {
    if (typeof document !== 'undefined' && document.hidden) {
      this.clear();
      this.onBlurHook?.();
    }
  };

  constructor(options: KeyboardTrackerOptions = {}) {
    this.preventSet = new Set(options.preventDefaultCodes ?? DEFAULT_PREVENT_CODES);
    this.onKeyDownHook = options.onKeyDown;
    this.onBlurHook = options.onBlur;
  }

  public attach(): void {
    if (this.attached || typeof window === 'undefined') return;
    this.attached = true;
    window.addEventListener('keydown', this.boundKeyDown, { passive: false });
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundBlur);
    document.addEventListener('visibilitychange', this.boundVisibility);
  }

  public detach(): void {
    if (!this.attached || typeof window === 'undefined') return;
    this.attached = false;
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundBlur);
    document.removeEventListener('visibilitychange', this.boundVisibility);
    this.clear();
  }

  public clear(): void {
    this.held.clear();
    this.latched.clear();
  }

  public isHeld(code: string): boolean {
    return this.held.has(code);
  }

  public isActive(code: string): boolean {
    return this.held.has(code) || this.latched.has(code);
  }

  public wasJustPressed(code: string): boolean {
    return this.latched.has(code);
  }

  public consumeJustPressed(): void {
    this.latched.clear();
  }
}
