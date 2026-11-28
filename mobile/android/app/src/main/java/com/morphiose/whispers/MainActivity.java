package com.morphiose.whispers;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MorphioseNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
