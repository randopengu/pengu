chrome.devtools.panels.create("Pengu Dev Tools", "", "panel.html", panel => {
  let view;
  panel.onShown.addListener(win => {
    view = win;
    win.penguVisible = true;
    win.penguRefresh?.();
  });
  panel.onHidden.addListener(() => {
    if (view) view.penguVisible = false;
  });
});
