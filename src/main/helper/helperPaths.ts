import path from 'node:path'

export interface HelperPathsInput {
  packaged: boolean
  resourcesPath: string
  appPath: string
  platform: NodeJS.Platform
  env: Record<string, string | undefined>
}

export interface HelperPaths {
  pythonPath: string
  scriptPath: string
}

// Where the Python program and its interpreter are. Pure, so it is easy to test.
//  - Installed app: both ship inside the installer's resources folder.
//  - Development: PIANOLEARNER_PYTHON if set, else python3 (python on Windows) from PATH.
export function helperPaths(input: HelperPathsInput): HelperPaths {
  const win = input.platform === 'win32'
  const p = win ? path.win32 : path.posix
  if (input.packaged) {
    return {
      pythonPath: win
        ? p.join(input.resourcesPath, 'python', 'python.exe')
        : p.join(input.resourcesPath, 'python', 'bin', 'python3'),
      scriptPath: p.join(input.resourcesPath, 'helper', 'main.py')
    }
  }
  const chosen = input.env.PIANOLEARNER_PYTHON
  return {
    pythonPath: chosen ? chosen : win ? 'python' : 'python3',
    scriptPath: p.join(input.appPath, 'helper', 'main.py')
  }
}
