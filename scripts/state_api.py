import gradio as gr
from fastapi import FastAPI
from fastapi.responses import JSONResponse

import modules.script_callbacks as script_callbacks
import modules.shared as shared

STATE_KEYS = ('state', 'state_txt2img', 'state_img2img', 'state_extensions')


class StateApi():
    """
    API endpoint for the State extension.
    Provides configuration data to the frontend JavaScript.
    Compatible with both AUTOMATIC1111 and Forge WebUI.
    """

    BASE_PATH = '/state'

    def get_path(self, path):
        return f"{self.BASE_PATH}{path}"

    def add_api_route(self, path: str, endpoint, **kwargs):
        return self.app.add_api_route(self.get_path(path), endpoint, **kwargs)

    def start(self, _: gr.Blocks, app: FastAPI):
        self.app = app
        self.add_api_route('/config.json', self.get_config, methods=['GET'])

    @staticmethod
    def get_choices(key):
        info = shared.opts.data_labels.get(key)
        if info is None or info.component_args is None:
            return []
        args = info.component_args() if callable(info.component_args) else info.component_args
        return list(args.get('choices', []))

    def get_config(self):
        """
        Build the state configuration from the live options.
        When "Save all supported elements" is enabled, every list is filled with all of its choices.
        """
        try:
            save_all = bool(getattr(shared.opts, 'state_save_all', True))
            config = {'state_save_all': save_all, 'state_ui': list(getattr(shared.opts, 'state_ui', []) or [])}
            for key in STATE_KEYS:
                config[key] = self.get_choices(key) if save_all else list(getattr(shared.opts, key, []) or [])
            return JSONResponse(content=config)
        except Exception as e:
            print(f"[State] Error loading config: {e}")
            return JSONResponse(content={})


try:
    api = StateApi()
    script_callbacks.on_app_started(api.start)
except Exception as e:
    print(f"[State] Error initializing API: {e}")
