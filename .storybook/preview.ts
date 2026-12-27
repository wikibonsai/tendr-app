import type { Decorator, Preview } from '@storybook/sveltekit';
import '../src/lib/gui/styles/app.css';
import AppContext from '../src/test/stories/fixtures/AppContext.svelte';

// every story renders inside the app context, as every view does under the layout;
// a story's `platform` parameter picks the host the app runs over, and its `vaultPath`
// parameter the vault open there
const appContext: Decorator = (_story, context) => ({
	Component: AppContext,
	props: { platform: context.parameters.platform, vaultPath: context.parameters.vaultPath },
});

const preview: Preview = {
	decorators: [appContext],
	parameters: {
		controls: {
			matchers: {
				color: /(background|color)$/i,
				date: /Date$/i
			}
		},
		a11y: {
			test: 'todo'
		}
	}
};

export default preview;
