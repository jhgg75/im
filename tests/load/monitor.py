"""Print only sanitized progress from a marked disposable load environment."""
import argparse
import json
from pathlib import Path
import time


def line(summary):
    progress = summary.get('progress') or {}
    resource = summary.get('resource') or {}
    return ' | '.join([
        't=' + str(summary.get('elapsedSeconds', 0)),
        summary.get('scenario', 'preparing'),
        'online=' + str(progress.get('connectedOnline', progress.get('connected', '-'))) + '/' + str(progress.get('target', '-')),
        'ack=' + str(progress.get('accepted', 0)) + '/' + str(progress.get('offered', 0)),
        'p95ms=' + str(progress.get('ackP95Ms', '-')),
        'freeMiB=' + str(resource.get('availableMiB', '-')),
        'prodMs=' + str(resource.get('productionHealthMs', '-')),
        'confirmed=' + json.dumps(summary.get('confirmed', {}), separators=(',', ':')),
    ])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', required=True, type=Path)
    args = parser.parse_args()
    state = args.root.resolve() / 'state'
    if json.loads((state / 'marker.json').read_text()).get('kind') != 'imapp-disposable-load-test':
        raise ValueError('Disposable environment marker required')
    started = time.monotonic()
    while time.monotonic() - started < 3600:
        try:
            summary = json.loads((state / 'live-summary.json').read_text())
            print(line(summary), flush=True)
            if summary.get('completed') or summary.get('abortReason'):
                print('FINISHED: ' + str(summary.get('abortReason') or 'completed'), flush=True)
                break
        except (OSError, ValueError):
            print('Preparing the isolated test instance...', flush=True)
        time.sleep(15)
