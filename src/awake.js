// Keeps this Mac awake while a phone has access, because a Mac that sleeps does not answer.
import { execFile, spawn } from 'node:child_process';

const LOW = 20;
const read = () => new Promise((res) => execFile('/usr/bin/pmset', ['-g', 'batt'], { timeout: 3000 }, (e, out) => res(e ? '' : String(out))));
// Without a power cable it stops at 20%, so that the battery does not run empty.
export const enough = (text) => !/'Battery Power'/.test(text) || !(Number(text.match(/(\d+)%/)?.[1]) <= LOW);

export class Awake {
  // The "-w" ends the helper together with TokTok, also when TokTok crashes.
  constructor({ wanted, power = read, run = () => spawn('/usr/bin/caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' }) }) { Object.assign(this, { wanted, power, run, job: null, state: 'off' }); }

  async check() {
    const ok = this.wanted() && enough(await this.power()), want = this.wanted();
    this.state = !want ? 'off' : ok ? 'on' : 'low';
    if (this.state !== 'on') { this.job?.kill(); this.job = null; }
    else if (!this.job) { const j = (this.job = this.run()), end = () => { if (this.job === j) this.job = null; }; j.on('exit', end).on('error', end); }
    return this.state;
  }
}
