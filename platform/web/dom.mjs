// Browser-only DOM primitives. The compiled render function supplies the tree.
function createPenguDOM() {
  let api, root, render, onEvent;
  const stack = [];
  const current = () => stack[stack.length - 1];
  function text(ptr) {
    const view = new DataView(api.memory.buffer);
    const size = view.getUint32(ptr, true);
    if (size > (view.byteLength-ptr-4)/4) throw new RangeError('invalid Pengu text');
    const units = new Uint32Array(view.buffer,ptr+4,size);
    let value = '';
    for (let i=0; i<size; i+=2048) value += String.fromCharCode(...units.subarray(i,i+2048));
    return value;
  }
  function refresh() {
    const tree = root.ownerDocument.createDocumentFragment();
    stack.length = 0;
    stack.push(tree);
    render();
    if (stack.length !== 1) throw new Error('unbalanced render tree');
    root.replaceChildren(tree);
  }
  const imports = {
    PenguDOM_openElement(id) {
      const tag = text(id);
      if (/^(?:script|iframe|object|embed|link|base|meta)$/i.test(tag)) throw new Error('invalid DOM tag');
      const el = root.ownerDocument.createElement(tag);
      current().appendChild(el);
      stack.push(el);
    },
    PenguDOM_attribute(key, value) {
      const name = text(key), val = text(value);
      if (/^on|^srcdoc$/i.test(name) || /^\s*javascript:/i.test(val)) throw new Error('invalid attribute');
      current().setAttribute(name,val);
    },
    PenguDOM_listen(event, entry) {
      const handler = text(entry), kind = text(event), fn = api[handler];
      if (typeof fn !== 'function') throw new Error('unknown event binding');
      current().addEventListener(kind, () => {
        onEvent?.(kind,handler);
        fn();
        refresh();
      });
    },
    PenguDOM_text(ptr) { current().appendChild(root.ownerDocument.createTextNode(text(ptr))); },
    PenguDOM_closeElement() { stack.pop(); }
  };
  return {imports, connect(exports) {
    api = exports;
    return {createInstance(component, element, observe) {
      onEvent = observe;
      root = element;
      render = api[component + '_render'];
      if (typeof render !== 'function') throw new Error('unknown view ' + component);
      refresh();
      return {refresh, destroy() {element.replaceChildren();}};
    }};
  }};
}
