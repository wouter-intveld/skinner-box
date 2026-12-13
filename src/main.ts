import { mount } from 'svelte'
import './app.css'
import App from './App.svelte'

try {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith('prices:')) localStorage.removeItem(key)
  }
} catch (e) {
  console.warn('Could not clear old cached prices', e)
}

const app = mount(App, {
  target: document.getElementById('app')!,
})

export default app
