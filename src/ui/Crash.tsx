/**
 * The page shown when a screen has crashed. It can still save a backup.
 * @module
 */
import { Component, type ReactNode } from 'react';
import { emergencyWords, encodeNow } from '../backup/file';
import { stamp } from '../lib/dates';
import { download } from './common';
import { WordList } from './Words';

/** If a page fails, say so and offer a way to save the data instead of leaving a blank screen. */
export class Crash extends Component<{ children: ReactNode }, { error?: Error; words?: string[] }> {
  state: { error?: Error; words?: string[] } = {};
  /** Called by React when a screen fails. */
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  /** The screens, or the crash page. */
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="fatal" role="alert">
        <h1>Something went wrong</h1>
        <p>Your data is still on this device. Try again, or save a backup file first.</p>
        <p>
          <small>{this.state.error.message}</small>
        </p>
        {this.state.words && (
          <>
            <p>
              <b>Write these 12 words down now.</b> Nothing else opens this backup.
            </p>
            <WordList words={this.state.words} />
          </>
        )}
        <div className="row wrap">
          <button
            className="primary"
            onClick={() => {
              location.hash = '/home';
              location.reload();
            }}
          >
            Try again
          </button>
          <button
            onClick={async () => {
              try {
                const words = await emergencyWords();
                if (words) this.setState({ words });
                download(await encodeNow(), `exfin-backup-${stamp()}.exfin`);
              } catch (e) {
                this.setState({ error: e as Error });
              }
            }}
          >
            Download backup
          </button>
        </div>
      </main>
    );
  }
}
