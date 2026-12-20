// 指令歷史：每次完整操作提交一步，保留最近 N 步；只存可序列化場景資料，不含 Blob
export class History {
  constructor(limit = 100) {
    this.limit = limit
    this.undoStack = []
    this.redoStack = []
  }

  clear() {
    this.undoStack = []
    this.redoStack = []
  }

  // before：變更前的場景狀態
  record(before, label = '') {
    this.undoStack.push({ state: JSON.stringify(before), label })
    if (this.undoStack.length > this.limit) this.undoStack.shift()
    this.redoStack = []
  }

  get canUndo() {
    return this.undoStack.length > 0
  }

  get canRedo() {
    return this.redoStack.length > 0
  }

  undo(current) {
    const entry = this.undoStack.pop()
    if (!entry) return null
    this.redoStack.push({ state: JSON.stringify(current), label: entry.label })
    return { state: JSON.parse(entry.state), label: entry.label }
  }

  redo(current) {
    const entry = this.redoStack.pop()
    if (!entry) return null
    this.undoStack.push({ state: JSON.stringify(current), label: entry.label })
    return { state: JSON.parse(entry.state), label: entry.label }
  }
}
