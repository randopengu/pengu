const video = document.querySelector('video')
const watch = document.getElementById('watch')

watch.hidden = false
video.controls = false
watch.onclick = () => {
  watch.hidden = true
  video.controls = true
  video.focus()
  video.play().catch(() => {
    if (video.error) video.replaceWith(Object.assign(document.createElement('a'), {
      href: video.currentSrc || 'pengu.mp4', textContent: 'Download the MP4'
    }))
  })
}
