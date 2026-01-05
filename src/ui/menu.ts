import {
  CircleStop,
  createIcons,
  Eye,
  GripVertical,
  Lightbulb,
  Loader2,
  Lock,
  Play,
  ScanEye,
  X,
} from 'lucide';

import { IS_MARKETPLACE } from '../constants';
import { createStealthHost } from './utils';

export interface MenuCallbacks {
  onSuggest: () => void;
  onToggleAuto: () => void;
  onToggleAutoHint: () => void;
  onClose: () => void;
}

export class FloatingMenu {
  private host: HTMLElement | null = null;
  private shadow: ShadowRoot | null = null;
  private container: HTMLElement | null = null;
  private suggestBtn: HTMLButtonElement | null = null;
  private autoHintBtn: HTMLButtonElement | null = null;
  private autoBtn: HTMLButtonElement | null = null;
  private callbacks: MenuCallbacks;

  // Drag state
  private isDragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private initialLeft = 0;
  private initialTop = 0;
  private dragBoundMouseMove: (e: MouseEvent) => void;
  private dragBoundMouseUp: () => void;

  constructor(callbacks: MenuCallbacks) {
    this.callbacks = callbacks;
    this.dragBoundMouseMove = this.onMouseMove.bind(this);
    this.dragBoundMouseUp = this.onMouseUp.bind(this);
  }

  public get isVisible() {
    return !!this.host;
  }

  public mount() {
    if (this.host) return;
    this.createDOM();
  }

  public destroy() {
    if (this.host) this.host.remove();
    this.host = null;
    this.shadow = null;
    this.container = null;
    document.removeEventListener('mousemove', this.dragBoundMouseMove);
    document.removeEventListener('mouseup', this.dragBoundMouseUp);
  }

  /**
   * Toggles the UI between "Active" and "Fair Play Locked" modes for Marketplace.
   */
  public updateMarketplaceStatus(isSafe: boolean) {
    if (!IS_MARKETPLACE) return;
    if (!this.suggestBtn || !this.autoHintBtn) return;

    if (!isSafe) {
      this.suggestBtn.disabled = true;
      this.suggestBtn.title = 'Disabled during Live Games (Fair Play)';
      this.suggestBtn.style.opacity = '0.5';
      this.suggestBtn.style.cursor = 'not-allowed';
      const suggestIcon = this.suggestBtn.querySelector('.gm-icon-container');
      if (suggestIcon) suggestIcon.innerHTML = '<i data-lucide="lock"></i>';

      this.autoHintBtn.disabled = true;
      this.autoHintBtn.title = 'Disabled during Live Games (Fair Play)';
      this.autoHintBtn.style.opacity = '0.5';
      this.autoHintBtn.style.cursor = 'not-allowed';
      this.autoHintBtn.classList.remove('active-mode');

      const hintIcon = this.autoHintBtn.querySelector('.gm-icon-container');
      const hintLabel = this.autoHintBtn.querySelector('.gm-label');

      if (hintIcon) hintIcon.innerHTML = '<i data-lucide="lock"></i>';
      if (hintLabel) hintLabel.textContent = 'Fair Play';

      createIcons({ icons: { Lock }, root: this.shadow as any });
    } else {
      this.suggestBtn.disabled = false;
      this.suggestBtn.title = '';
      this.suggestBtn.style.opacity = '';
      this.suggestBtn.style.cursor = '';
      this.setSuggestLoading(false);

      this.autoHintBtn.disabled = false;
      this.autoHintBtn.title = '';
      this.autoHintBtn.style.opacity = '';
      this.autoHintBtn.style.cursor = '';

      if (this.autoHintBtn.classList.contains('active-mode')) {
        this.setAutoHintState(true);
      } else {
        this.setAutoHintState(false);
      }
    }
  }

  public setSuggestLoading(isLoading: boolean) {
    if (!this.suggestBtn) return;
    if (IS_MARKETPLACE) {
      const isFairPlayLocked = this.suggestBtn.title && this.suggestBtn.title.includes('Fair Play');
      if (isFairPlayLocked) return;
    }
    const iconContainer = this.suggestBtn.querySelector('.gm-icon-container');
    if (!iconContainer) return;

    if (isLoading) {
      this.suggestBtn.disabled = true;
      iconContainer.innerHTML = '<i data-lucide="loader-2" class="gm-spin"></i>';
      createIcons({ icons: { Loader2 }, root: this.shadow as any });
    } else {
      this.suggestBtn.disabled = false;
      iconContainer.innerHTML = '<i data-lucide="lightbulb"></i>';
      createIcons({ icons: { Lightbulb }, root: this.shadow as any });
    }
  }

  public setAutoHintState(isActive: boolean) {
    if (!this.autoHintBtn) return;
    if (this.autoHintBtn.disabled && IS_MARKETPLACE) return;

    const iconContainer = this.autoHintBtn.querySelector('.gm-icon-container');
    const label = this.autoHintBtn.querySelector('.gm-label');

    if (isActive) {
      this.autoHintBtn.classList.add('active-mode');
      if (label) label.textContent = 'Hinting...';
      if (iconContainer) {
        iconContainer.innerHTML = '<i data-lucide="scan-eye"></i>';
        createIcons({ icons: { ScanEye }, root: this.shadow as any });
      }
    } else {
      this.autoHintBtn.classList.remove('active-mode');
      if (label) label.textContent = 'Auto Hint';
      if (iconContainer) {
        iconContainer.innerHTML = '<i data-lucide="eye"></i>';
        createIcons({ icons: { Eye }, root: this.shadow as any });
      }
    }
  }

  public setAutoState(isRunning: boolean) {
    if (!this.container || !this.autoBtn) return;

    const dot = this.container.querySelector('#gm-status-dot');
    const iconContainer = this.autoBtn.querySelector('.gm-icon-container');
    const label = this.autoBtn.querySelector('.gm-label');

    if (isRunning) {
      if (dot) dot.classList.add('active');
      this.autoBtn.classList.add('active-auto');
      if (label) label.textContent = 'Stop Auto';
      if (iconContainer) {
        iconContainer.innerHTML = '<i data-lucide="circle-stop"></i>';
        createIcons({ icons: { CircleStop }, root: this.shadow as any });
      }
    } else {
      if (dot) dot.classList.remove('active');
      this.autoBtn.classList.remove('active-auto');
      if (label) label.textContent = 'Auto Play';
      if (iconContainer) {
        iconContainer.innerHTML = '<i data-lucide="play"></i>';
        createIcons({ icons: { Play }, root: this.shadow as any });
      }
    }
  }

  private onMouseDown(e: MouseEvent) {
    if (!this.host) return;
    if ((e.target as HTMLElement).closest('button')) return;

    this.isDragging = true;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;

    const rect = this.host.getBoundingClientRect();
    this.initialLeft = rect.left;
    this.initialTop = rect.top;

    this.host.style.bottom = 'auto';
    this.host.style.right = 'auto';
    this.host.style.left = `${this.initialLeft}px`;
    this.host.style.top = `${this.initialTop}px`;

    document.body.style.userSelect = 'none';
    document.addEventListener('mousemove', this.dragBoundMouseMove);
    document.addEventListener('mouseup', this.dragBoundMouseUp);
  }

  private onMouseMove(e: MouseEvent) {
    if (!this.isDragging || !this.host) return;
    const dx = e.clientX - this.dragStartX;
    const dy = e.clientY - this.dragStartY;
    this.host.style.left = `${this.initialLeft + dx}px`;
    this.host.style.top = `${this.initialTop + dy}px`;
  }

  private onMouseUp() {
    this.isDragging = false;
    document.body.style.userSelect = '';
    document.removeEventListener('mousemove', this.dragBoundMouseMove);
    document.removeEventListener('mouseup', this.dragBoundMouseUp);
  }

  private createDOM() {
    const { host, shadow } = createStealthHost({
      position: 'fixed',
      zIndex: '99999',
      pointerEvents: 'none',
    });

    this.host = host;
    this.shadow = shadow;

    this.host.style.bottom = '20px';
    this.host.style.left = '20px';
    this.host.style.top = 'auto';
    this.host.style.width = 'auto';
    this.host.style.height = 'auto';

    const menu = document.createElement('div');
    menu.className = 'gm-floating-menu';
    menu.style.position = 'relative';
    menu.style.bottom = 'auto';
    menu.style.left = 'auto';
    menu.style.top = 'auto';
    menu.style.right = 'auto';

    const titleText = IS_MARKETPLACE ? 'Chess Coach' : 'Grandmaster';
    const header = document.createElement('div');
    header.className = 'gm-header';
    header.innerHTML = `
      <div class="gm-header-title-group">
        <span class="gm-drag-handle" title="Drag to move"><i data-lucide="grip-vertical"></i></span>
        <span>${titleText}</span>
      </div>
      <button class="gm-settings-icon" title="Close Overlay">
          <i data-lucide="x"></i>
      </button>
    `;
    header.addEventListener('mousedown', this.onMouseDown.bind(this));
    menu.appendChild(header);

    const actions = document.createElement('div');
    actions.className = 'gm-actions';

    this.suggestBtn = document.createElement('button');
    this.suggestBtn.className = 'gm-btn';
    this.suggestBtn.innerHTML = `
      <div class="gm-icon-container"><i data-lucide="lightbulb"></i></div>
      <span>Suggest Move</span>
    `;
    this.suggestBtn.onclick = () => this.callbacks.onSuggest();

    this.autoHintBtn = document.createElement('button');
    this.autoHintBtn.className = 'gm-btn';
    this.autoHintBtn.innerHTML = `
      <div class="gm-icon-container"><i data-lucide="eye"></i></div>
      <span class="gm-label">Auto Hint</span>
    `;
    this.autoHintBtn.onclick = () => this.callbacks.onToggleAutoHint();

    actions.appendChild(this.suggestBtn);
    actions.appendChild(this.autoHintBtn);

    if (!IS_MARKETPLACE) {
      this.autoBtn = document.createElement('button');
      this.autoBtn.className = 'gm-btn';
      this.autoBtn.innerHTML = `
        <div class="gm-icon-container"><i data-lucide="play"></i></div>
        <span class="gm-label">Auto Play</span>
        <div class="gm-status-dot" id="gm-status-dot"></div>
      `;
      this.autoBtn.onclick = () => this.callbacks.onToggleAuto();
      actions.appendChild(this.autoBtn);
    }

    menu.appendChild(actions);

    const closeBtn = menu.querySelector('.gm-settings-icon') as HTMLButtonElement;
    closeBtn.onclick = (e) => {
      e.stopPropagation();
      this.callbacks.onClose();
    };

    this.shadow.appendChild(menu);
    this.container = menu;

    createIcons({
      icons: {
        GripVertical,
        X,
        Lightbulb,
        Play,
        CircleStop,
        Loader2,
        Eye,
        ScanEye,
        Lock,
      },
      root: this.shadow as any,
    });
  }
}
