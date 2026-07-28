/** 扩展 Window，声明 MetaMask 注入的 ethereum 对象（供 TS 校验） */
declare global {
  interface Window {
    ethereum?: {
      request: (args: { method: string; params?: any[] }) => Promise<any>
      on: (event: string, callback: (...args: any[]) => void) => void
      removeListener?: (event: string, callback: (...args: any[]) => void) => void
      removeAllListeners: (event: string) => void
      isMetaMask?: boolean
    }
  }
}

export {}
