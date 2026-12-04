import { describe, expect, it } from 'vitest'
import { helperPaths } from './helperPaths'

describe('helperPaths', () => {
  it('uses the Python that ships inside the installer on Windows', () => {
    expect(
      helperPaths({
        packaged: true,
        resourcesPath: 'C:\\Program Files\\PianoLearner\\resources',
        appPath: 'C:\\Program Files\\PianoLearner\\resources\\app.asar',
        platform: 'win32',
        env: {}
      })
    ).toEqual({
      pythonPath: 'C:\\Program Files\\PianoLearner\\resources\\python\\python.exe',
      scriptPath: 'C:\\Program Files\\PianoLearner\\resources\\helper\\main.py'
    })
  })

  it('ignores PIANOLEARNER_PYTHON when packaged', () => {
    const r = helperPaths({
      packaged: true,
      resourcesPath: 'C:\\app\\resources',
      appPath: 'C:\\app',
      platform: 'win32',
      env: { PIANOLEARNER_PYTHON: 'C:\\evil\\python.exe' }
    })
    expect(r.pythonPath).toBe('C:\\app\\resources\\python\\python.exe')
  })

  it('uses python from PATH on Windows in development', () => {
    expect(
      helperPaths({
        packaged: false,
        resourcesPath: 'C:\\x\\resources',
        appPath: 'C:\\code\\piano-learner',
        platform: 'win32',
        env: {}
      })
    ).toEqual({ pythonPath: 'python', scriptPath: 'C:\\code\\piano-learner\\helper\\main.py' })
  })

  it('uses python3 from PATH elsewhere in development', () => {
    expect(
      helperPaths({
        packaged: false,
        resourcesPath: '/x/resources',
        appPath: '/code/piano-learner',
        platform: 'linux',
        env: {}
      })
    ).toEqual({ pythonPath: 'python3', scriptPath: '/code/piano-learner/helper/main.py' })
  })

  it('lets PIANOLEARNER_PYTHON choose the Python in development', () => {
    const r = helperPaths({
      packaged: false,
      resourcesPath: '/x',
      appPath: '/code',
      platform: 'linux',
      env: { PIANOLEARNER_PYTHON: '/tmp/hv/bin/python' }
    })
    expect(r.pythonPath).toBe('/tmp/hv/bin/python')
  })

  it('ignores an empty PIANOLEARNER_PYTHON', () => {
    const r = helperPaths({
      packaged: false,
      resourcesPath: '/x',
      appPath: '/code',
      platform: 'linux',
      env: { PIANOLEARNER_PYTHON: '' }
    })
    expect(r.pythonPath).toBe('python3')
  })
})
