#!/bin/bash
cd "$(dirname "$0")"
echo "==================================================="
echo "Crazy Gale App - Starting..."
echo "==================================================="
echo ""
echo "Installing dependencies..."
npm install
echo ""
echo "Starting the development server..."
sleep 2 && open http://localhost:3000 &
npm run dev
