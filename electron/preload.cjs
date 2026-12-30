const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('swingstrDesktop', {
  enabled: true,
  swingChat: ipcRenderer.sendSync('swing-chat-enabled') ? {
    send: (text) => ipcRenderer.invoke('swing-chat-send', text),
    stop: () => ipcRenderer.invoke('swing-chat-stop'),
    reset: () => ipcRenderer.invoke('swing-chat-reset'),
    answer: (id, allow) => ipcRenderer.invoke('swing-chat-answer', id, allow),
    onEvent: (callback) => {
      const listener = (_event, data) => callback(data)
      ipcRenderer.on('swing-chat-event', listener)
      return () => ipcRenderer.removeListener('swing-chat-event', listener)
    },
  } : null,
  saveExport: (payload) => ipcRenderer.invoke('save-export', payload),
  onControlCommand: (callback) => {
    const listener = async (_event, command) => {
      try {
        const result = await callback(command.name, command.args)
        ipcRenderer.send('control-result', { id: command.id, result })
      } catch (error) {
        ipcRenderer.send('control-result', { id: command.id, error: error.message })
      }
    }
    ipcRenderer.on('control-command', listener)
    return () => ipcRenderer.removeListener('control-command', listener)
  },
  libraryDir: () => ipcRenderer.sendSync('library-dir'),
  libraryInfo: () => ipcRenderer.sendSync('library-info'),
  libraryChangedSinceLoad: () => ipcRenderer.sendSync('library-changed-since-load'),
  libraryChangedSinceLoadAsync: () => ipcRenderer.invoke('library-changed-since-load-async'),
  chooseLibraryLocation: () => ipcRenderer.invoke('choose-library-location'),
  resetLibraryLocation: () => ipcRenderer.invoke('reset-library-location'),
  listInbox: () => ipcRenderer.invoke('list-inbox'),
  loadInboxVideo: (name) => ipcRenderer.invoke('load-inbox-video', name),
  getInboxVideoUrl: (name) => ipcRenderer.invoke('get-inbox-video-url', name),
  removeInboxVideo: (name) => ipcRenderer.invoke('remove-inbox-video', name),
  loadStudents: () => ipcRenderer.sendSync('load-students'),
  saveStudents: (payload) => ipcRenderer.invoke('save-students', payload),
  loadTemplates: () => ipcRenderer.invoke('load-templates'),
  saveTemplates: (templates) => ipcRenderer.invoke('save-templates', templates),
  saveVideo: (videoId, buffer, ext, meta) => ipcRenderer.invoke('save-video', videoId, buffer, ext, meta),
  loadVideo: (videoId) => ipcRenderer.invoke('load-video', videoId),
  getVideoUrl: (videoId) => ipcRenderer.invoke('get-video-url', videoId),
  copyLibraryVideo: (videoId, sourceRelPath, meta) => ipcRenderer.invoke('copy-library-video', videoId, sourceRelPath, meta),
  deleteVideo: (videoId) => ipcRenderer.invoke('delete-video', videoId),
  downloadYouTube: (url) => ipcRenderer.invoke('download-youtube', url),
  cancelYouTube: () => ipcRenderer.invoke('cancel-youtube'),
  onYouTubeProgress: (callback) => {
    const listener = (_event, data) => callback(data)
    ipcRenderer.on('youtube-progress', listener)
    return () => ipcRenderer.removeListener('youtube-progress', listener)
  },
})
