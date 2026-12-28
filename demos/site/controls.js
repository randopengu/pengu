const video = document.querySelector('video')
const controls = document.querySelector('.links')
for (const button of controls.querySelectorAll('button[data-time]')) {
  button.onclick = () => {
    video.currentTime = Number(button.dataset.time)
    video[button.dataset.action]()?.catch(() => video.focus())
  }
}
controls.hidden = false
