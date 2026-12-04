import { describe, expect, it } from 'vitest'
import { updateWords } from './updates'

describe('updateWords', () => {
  it('says nothing has been checked yet, and when the check happens', () => {
    expect(updateWords({ state: 'notChecked' })).toBe('Not checked yet. The app looks for updates a few seconds after it starts.')
  })
  it('says the newest version is installed when idle', () => {
    expect(updateWords({ state: 'idle' })).toBe('You have the newest version.')
  })
  it('says it is checking', () => {
    expect(updateWords({ state: 'checking' })).toBe('Checking for updates…')
  })
  it('names the version being downloaded', () => {
    expect(updateWords({ state: 'downloading', version: '0.2.0' })).toBe('Downloading version 0.2.0…')
  })
  it('asks for a restart when the update is ready', () => {
    expect(updateWords({ state: 'ready', version: '0.2.0' })).toBe('Version 0.2.0 is ready. Restart to use it.')
  })
  it('says plainly when the check failed', () => {
    expect(updateWords({ state: 'error' })).toBe('Could not check for updates. Check the internet connection, then press Check for updates.')
  })
  it('does not print "undefined" when the version is missing', () => {
    expect(updateWords({ state: 'downloading' })).toBe('Downloading the new version…')
    expect(updateWords({ state: 'ready' })).toBe('The new version is ready. Restart to use it.')
  })
  it('says it checked a moment ago when a press was ignored for being too soon', () => {
    expect(updateWords({ state: 'idle', checkedJustNow: true })).toBe('Checked a moment ago.')
  })
  it('does not say that for any other state', () => {
    expect(updateWords({ state: 'checking', checkedJustNow: true })).toBe('Checking for updates…')
    expect(updateWords({ state: 'error', checkedJustNow: true })).toBe(updateWords({ state: 'error' }))
  })
})
