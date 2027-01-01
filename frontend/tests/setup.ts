// Minimal DOM stubs for jsdom so @material/web custom elements can register and render in unit tests.
// Each method/property is added only when the runtime lacks it.

if (typeof ElementInternals !== 'undefined') {
  const proto = ElementInternals.prototype as unknown as Record<string, unknown>;
  if (typeof proto.setFormValue !== 'function') proto.setFormValue = () => {};
  if (typeof proto.setValidity !== 'function') proto.setValidity = () => {};
  if (typeof proto.checkValidity !== 'function') proto.checkValidity = () => true;
  if (typeof proto.reportValidity !== 'function') proto.reportValidity = () => true;
  if (!('validity' in proto)) {
    Object.defineProperty(proto, 'validity', { configurable: true, get: () => ({}) });
  }
  if (!('validationMessage' in proto)) {
    Object.defineProperty(proto, 'validationMessage', { configurable: true, get: () => '' });
  }
  if (!('willValidate' in proto)) {
    Object.defineProperty(proto, 'willValidate', { configurable: true, get: () => false });
  }
  if (!('form' in proto)) {
    Object.defineProperty(proto, 'form', { configurable: true, get: () => null });
  }
  if (!('states' in proto)) {
    const statesMap = new WeakMap<object, Set<string>>();
    Object.defineProperty(proto, 'states', {
      configurable: true,
      get(this: object) {
        let set = statesMap.get(this);
        if (!set) {
          set = new Set<string>();
          statesMap.set(this, set);
        }
        return set;
      },
    });
  }
}

if (typeof CSSStyleSheet !== 'undefined') {
  if (typeof CSSStyleSheet.prototype.replaceSync !== 'function') {
    CSSStyleSheet.prototype.replaceSync = function replaceSync() {};
  }
  if (typeof CSSStyleSheet.prototype.replace !== 'function') {
    CSSStyleSheet.prototype.replace = function replace() {
      return Promise.resolve(this);
    };
  }
}

if (typeof ShadowRoot !== 'undefined' && !('adoptedStyleSheets' in ShadowRoot.prototype)) {
  Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', {
    configurable: true,
    get() {
      return [];
    },
    set() {},
  });
}

if (typeof HTMLDialogElement !== 'undefined') {
  if (typeof HTMLDialogElement.prototype.showModal !== 'function') {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute('open', '');
    };
  }
  if (typeof HTMLDialogElement.prototype.close !== 'function') {
    HTMLDialogElement.prototype.close = function close(returnValue?: string) {
      if (returnValue !== undefined) this.returnValue = returnValue;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  }
}

if (typeof Element !== 'undefined' && typeof Element.prototype.animate !== 'function') {
  Element.prototype.animate = function animate(): Animation {
    return {
      finished: Promise.resolve(),
      cancel() {},
      finish() {},
      pause() {},
      play() {},
      addEventListener() {},
      removeEventListener() {},
    } as unknown as Animation;
  };
}

if (typeof IntersectionObserver === 'undefined') {
  globalThis.IntersectionObserver = class IntersectionObserver {
    readonly root = null;
    readonly rootMargin = '0px';
    readonly thresholds = [0];
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  } as unknown as typeof globalThis.IntersectionObserver;
}
