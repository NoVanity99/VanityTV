import type { ReactNode } from 'react';
import { SETTING_CHOICES, type Settings, type UserSummary } from '@vanitytv/core';
import { client, useSession } from '../app/client';
import { navigate } from '../app/router';
import { updateSettings, useSettings } from '../app/settings';
import { useFocusContent } from '../app/Shell';
import { useTitle } from '../app/useTitle';
import { Button } from '../components/Button';
import { Menu, type MenuOption } from '../components/Menu';
import { canUpdate, checkForUpdatesNow } from '../components/UpdatePrompt';

function Row({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div className="setting">
      <div className="setting-text">
        <div className="setting-title">{title}</div>
        {description ? <div className="setting-description">{description}</div> : null}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

type ChoiceKey = keyof typeof SETTING_CHOICES;

function Choice<K extends ChoiceKey>({
  name,
  title,
  settings,
  label,
  autoFocus,
}: {
  name: K;
  title: string;
  settings: Settings;
  label: (value: Settings[K]) => string;
  autoFocus?: boolean;
}) {
  const choices = SETTING_CHOICES[name] as unknown as readonly Settings[K][];
  const options: MenuOption<string>[] = choices.map((value) => ({
    value: String(value),
    label: label(value),
  }));
  const pick = (raw: string) => {
    const value = choices.find((v) => String(v) === raw);
    if (value !== undefined) updateSettings({ [name]: value } as Partial<Settings>);
  };
  return <Menu label={title} showLabel={false} value={String(settings[name])} options={options} onSelect={pick} align="right" autoFocus={autoFocus} />;
}

function Toggle({ name, title, settings }: { name: 'autoSkipIntros' | 'showHomeBanner' | 'autoCheckUpdates'; title: string; settings: Settings }) {
  const on = settings[name];
  return (
    <Button className="setting-toggle" role="switch" aria-checked={on} aria-label={title} onClick={() => updateSettings({ [name]: !on })}>
      {on ? 'On' : 'Off'}
    </Button>
  );
}

const seconds = (value: number) => `${value} seconds`;

export function SettingsScreen({ user }: { user: UserSummary }) {
  const settings = useSettings();
  const session = useSession();
  useTitle('Settings');
  useFocusContent(true);
  const server = session.status === 'signedIn' ? session.server : null;

  return (
    <div className="settings">
      <h1>Settings</h1>

      <section aria-label="Playback">
        <h2 className="settings-heading">Playback</h2>
        <Row title="When an episode ends" description="What happens when there is another episode to watch.">
          <Choice
            name="nextEpisode"
            autoFocus
            title="When an episode ends"
            settings={settings}
            label={(value) =>
              value === 'countdown' ? 'Play the next after a countdown' : value === 'immediately' ? 'Play the next right away' : 'Stop'
            }
          />
        </Row>
        <Row title="Skip intros automatically" description="Jumps over intros and recaps without asking, when your server has marked them.">
          <Toggle name="autoSkipIntros" title="Skip intros automatically" settings={settings} />
        </Row>
        <Row title="Subtitles" description="Whether videos start with subtitles. You can always change them in the player.">
          <Choice
            name="subtitles"
            title="Subtitles"
            settings={settings}
            label={(value) => (value === 'server' ? 'Use my Jellyfin preferences' : 'Off until I turn them on')}
          />
        </Row>
        <Row title="Starting speed" description="The speed every video starts at.">
          <Choice name="defaultSpeed" title="Starting speed" settings={settings} label={(value) => (value === 1 ? 'Normal' : `${value}×`)} />
        </Row>
        <Row title="Back button" description="How far the back button rewinds.">
          <Choice name="seekBackSeconds" title="Back button" settings={settings} label={seconds} />
        </Row>
        <Row title="Forward button" description="How far the forward button skips.">
          <Choice name="seekForwardSeconds" title="Forward button" settings={settings} label={seconds} />
        </Row>
        <Row title="Streaming quality" description="A lower limit uses less data; the server converts the video to fit.">
          <Choice
            name="maxStreamingMbps"
            title="Streaming quality"
            settings={settings}
            label={(value) => (value === 0 ? 'Best available' : `Up to ${value} Mbps`)}
          />
        </Row>
      </section>

      <section aria-label="Home">
        <h2 className="settings-heading">Home</h2>
        <Row title="Featured banner" description="The large title at the top of Home.">
          <Toggle name="showHomeBanner" title="Featured banner" settings={settings} />
        </Row>
      </section>

      <section aria-label="App">
        <h2 className="settings-heading">App</h2>
        {canUpdate() ? (
          <>
            <Row title="Check for updates automatically" description="Looks for a new version at launch and every few hours.">
              <Toggle name="autoCheckUpdates" title="Check for updates automatically" settings={settings} />
            </Row>
            <Row title="Version" description={`VanityTV ${__APP_VERSION__}`}>
              <Button onClick={checkForUpdatesNow}>Check now</Button>
            </Row>
          </>
        ) : (
          <Row title="Version" description={`VanityTV ${__APP_VERSION__}`}>
            {null}
          </Row>
        )}
        <Row title="Account" description={server ? `${user.name} on ${server.name}` : user.name}>
          <Button
            onClick={() => {
              navigate('/', { replace: true });
              void client.signOut();
            }}
          >
            Sign out
          </Button>
        </Row>
      </section>
    </div>
  );
}
